import type {Catalog} from '../catalog.ts';
import type {ModelRoute, Provider, NodeConfig} from '../contracts.ts';
import {currentLoad} from '../inference-load.ts';

// Public logical names only. Account labels, provider URLs, hostnames, raw
// telemetry, topology identifiers and command lines must not enter chat.
function profile(node:NodeConfig, ordinal:number) {
    if (node.kind==='strix' && (node.id==='strix01'||node.id==='strix02'))
        return {name:node.id==='strix01'?'01-EVO-X3':'02-EVO-X3',backend:'Strix Halo',profileCpu:'Ryzen AI MAX+ 395',profileGpu:'Radeon 8060S',memory:'unified'};
    if(node.kind==='cuda' && node.id==='aireward')
        return {name:'Server-Prod-GPU',backend:'CUDA',profileCpu:'Core i9-14900KF',profileGpu:'RTX 3090',memory:'dedicated'};
    return {name:'Node-'+ordinal,backend:node.kind,memory:node.kind==='strix'?'unified':'unspecified'};
}

export function placement(catalog:Catalog,provider:Provider,route:ModelRoute) {
    const ids=new Set([...(provider.inferenceHostNodeIds??[]),...provider.nodeIds,...route.nodeIds]);
    const groups=new Set([...route.resourceGroupIds,...provider.resourceGroupIds]);
    for (const group of catalog.config.resourceGroups) if (groups.has(group.id)) for(const id of group.nodeIds) ids.add(id);
    const nodes=catalog.config.nodes.flatMap((n,i)=>ids.has(n.id)?[profile(n,i+1).name]:[]);
    return {...(nodes.length?{nodes}:{}),...(provider.inferenceDevice && {device:provider.inferenceDevice})};
}

export function residency(catalog:Catalog,provider:Provider,route:ModelRoute) {
    const probe=catalog.config.providers.find(p=>p.id===provider.id)?.loadProbe;
    if (!probe) return;
    const load=currentLoad(catalog.loadObservations.get(provider.id),probe);
    if(!load?.residentModel || !['available','busy'].includes(load.status)) return;
    return load.residentModel===route.model;
}

export function hardware(catalog:Catalog,visible:Set<string>) {
    return catalog.config.nodes.flatMap((node,i)=>{
        const info=profile(node,i+1);
        if (!visible.has(info.name)) return [];
        const t=catalog.telemetry.get(node.id);
        const recent=(date?:string)=>!!date && Math.abs(Date.now()-Date.parse(date))<30000;
        const fresh=t?.quality==='measured' && t.status==='online' && recent(t.observedAt);
        const gib=(value?:number)=>value && Number.isFinite(value) && value>0?Math.round(value/2**30*10)/10:undefined;
        const free=(total?:number,used?:number)=>total && used!==undefined && used>=0 && used<=total?Math.round((total-used)/2**30*10)/10:undefined;
        const dedicated=node.kind==='cuda';
        const cards=t?.details?.gpus;
        const gpuName=Array.isArray(cards) && typeof cards[0]?.name==='string'
            ? cards[0].name.match(/\b(?:RTX [0-9]{4}(?: Ti)?|Radeon [0-9]{4}S)\b/i)?.[0] : undefined;
        const ram=fresh && recent(t.metricObservedAt?.ramTotalBytes??t.observedAt) && recent(t.metricObservedAt?.ramUsedBytes??t.observedAt);
        const gpu=fresh && dedicated && recent(t.metricObservedAt?.gpuMemoryTotalBytes??t.observedAt) && recent(t.metricObservedAt?.gpuMemoryUsedBytes??t.observedAt);
        const disk=fresh && recent(t.metricObservedAt?.diskTotalBytes??t.observedAt) && recent(t.metricObservedAt?.diskUsedBytes??t.observedAt);
        return [{...info,...(gpuName&&{gpu:gpuName}),status:fresh?'online':t?.status==='online'?'stale':t?.status??'unknown',
            ...(t?.quality==='measured' && {ramGiB:gib(t.ramTotalBytes),...(dedicated&&{vramGiB:gib(t.gpuMemoryTotalBytes)})}),
            ...(ram&&{freeRamGiB:free(t.ramTotalBytes,t.ramUsedBytes)}),
            ...(gpu&&{freeVramGiB:free(t.gpuMemoryTotalBytes,t.gpuMemoryUsedBytes)}),
            ...(disk&&{freeDiskGiB:free(t.diskTotalBytes,t.diskUsedBytes)})}];
    });
}
