/** Public, owner-scoped records. Never include worker commands, absolute paths or credentials. */
export type MediaType = 'image.generate'|'image.texture'|'image.edit'|'mesh.from_image'|'rig.auto'|'video.generate'|import('./studio/operations.ts').StudioType;
export interface MediaModel {
    id:string; name:string; description?:string; autoDepth?:boolean; procedural?:boolean; types:MediaType[]; source:string; revision:string; code_commit:string;
    license:string; vram_mb:number; node:string; busy:boolean; queue:number;
    weights?:{source:string;revision:string;file:string;sha256:string}[];
}
export interface MediaFile {name:string; mime:string; bytes:number; sha256:string}
export interface MediaJob {
    job_id:string;
    conversationId:string;
    runId?:string;
    /** Coordinator-issued generate_asset identity within this turn. */
    actionId?:string;
    type:MediaType;
    model:MediaModel;
    seed:number;
    planId?:string;
    stageId?:string;
    parentJobId?:string;
    sources?:{role:string;jobId?:string;name:string;sha256:string;startFrame?:number;frames?:number}[];
    started_at?:string;
    retained?:boolean;
    params:{prompt:string;width:number;height:number;steps?:number;views?:number;frames?:number;target_polygons?:number;export?:string[];camera?:'locked'|'push'|'pan';foreground?:'leaf'|'none';master?:boolean;startFrame?:number;triangleBudget?:number;actorHeight?:number;opacity?:number;foregroundDepth?:number;effectStart?:number;effectEnd?:number;depth?:'auto';mask?:'auto';key?:{rgb:string;tolerance:number;softness:number};track?:{x:number;y:number;radius:number}};
    created_at:string;
    finished_at?:string;
    status:'queued'|'running'|'succeeded'|'failed'|'cancelled';
    position?:number;
    progress?:number;
    error?:string;
    inputs:MediaFile[];
    outputs:MediaFile[];
    metrics:{duration_s:number|null;clip_duration_s?:number|null;peak_vram_mb:number|null;triangles:number|null;bones:number|null;animations?:number|null;frames:number|null;fps:number|null};
    host:{gpu:string;driver:string;cuda:string|null};
}
