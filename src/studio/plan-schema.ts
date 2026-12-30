import type {MediaFile,MediaJob,MediaModel,MediaType} from '../media-contracts.ts';
import {paramsFor} from '../media/parameters.ts';
import {assert,hash,integer,object,str} from '../util.ts';
import {canUse,shotType,studioRoles,studioType} from './operations.ts';

export interface Link {stageId?:string;jobId?:string;index:number;digest?:string}
interface Edit extends Link {startFrame:number;frames:number}
export interface Step {
    id:string;type:MediaType;modelId:string;pin:string;prompt:string;seed:number;width?:number;height?:number;
    params?:Omit<MediaJob['params'],'prompt'|'width'|'height'>;
    input?:Link;auxiliary?:Record<string,Link>;cuts?:Edit[];review:boolean;
    jobId?:string;attempt:number;outputs?:MediaFile[];approvedAt?:string;
}
export interface Production {
    id:string;ownerId:string;projectId:string;conversationId:string;revision:number;signature:string;
    steps:Step[];createdAt:string;updatedAt:string;state:'running'|'review'|'failed'|'cancelled'|'succeeded';
    position:number;version:number;error?:string;
}
export const pin=(m:MediaModel)=>hash(JSON.stringify({...m,busy:false,queue:0}));
export function exact(value:unknown,keys:string[]){
    const data=object(value);
    assert(Object.keys(data).every(k=>keys.includes(k)),400,'STUDIO_FIELD','Campo non previsto.');
    return data;
}
const valid=(ok:unknown):void=>{assert(ok,400,'STUDIO_STEP','Verifica operazione, sorgente, ordine e durata delle fasi.');};
const glb='model/gltf-binary',mp4='video/mp4',png='image/png';
function predicted(stage:Step,index:number) {
    if(stage.type.startsWith('image.'))return index<(stage.params?.views??1)?png:'';
    if(stage.type==='scene.game'||stage.type==='scene.unreal')return index===0?'application/zip':index<=2?glb:'';
    if(shotType(stage.type)&&index===1)return png;
    if(index!==0)return '';
    return stage.type==='video.generate'||shotType(stage.type)?mp4:glb;
}
// Resolve ordered dependencies and pin all outside inputs before scheduling
// any work. The server alone can materialize file bytes and paths.
export function readSteps(raw:unknown,models:MediaModel[],source:(key:string,index:number)=>MediaJob,seed:()=>number){
    assert(Array.isArray(raw)&&raw.length>0&&raw.length<=8,400,'STUDIO_LENGTH','Indica da una a otto fasi.');
    const stages:Step[]=[];
    for(const entry of raw){
        const b=exact(entry,['id','type','modelId','prompt','width','height','input','params','seed','review','cuts','auxiliary']);
        const id=str(b.id,'Fase',40),type=b.type as MediaType;
        valid(/^[a-z][a-z0-9_-]*$/.test(id)&&!stages.some(s=>s.id===id)&&(b.review===undefined||typeof b.review==='boolean'));
        const model=models.find(m=>m.id===b.modelId && m.types.includes(type));
        assert(model,409,'STUDIO_MODEL','Generatore non disponibile per questa fase.');
        if(b.params!==undefined&&!studioType(type))exact(b.params,['steps','views','frames','target_polygons','export']);
        const params=paramsFor(b,type);
        valid(!params.mask||model.autoDepth);
        valid(!params.depth||model.autoDepth && (b.cuts||b.input));
        valid(!params.track||b.input);
        const step:Step={id,type,modelId:model.id,pin:pin(model),prompt:params.prompt,review:b.review===true,
            seed:integer(b.seed,seed(),0,2147483647),attempt:0,params:b.params as Step['params'],
            ...(b.width!==undefined&&{width:params.width}),...(b.height!==undefined&&{height:params.height})};
        const read=(raw:unknown,accept:(mime:string,model:string,frames?:number)=>boolean,cut=false)=>{
            const r=exact(raw,['stageId','jobId','index',...(cut?['frames','startFrame']:[])]);
            valid((r.stageId===undefined)!==(r.jobId===undefined));
            const index=integer(r.index,0,0,7);
            if(r.stageId!==undefined){
                const prior=stages.find(x=>x.id===r.stageId);
                assert(prior,400,'STUDIO_ORDER','Le sorgenti devono precedere la fase che le utilizza.');
                const mime=predicted(prior,index);
                valid(mime && accept(mime,prior.modelId,paramsFor({...prior},prior.type).frames));
                return {stageId:prior.id,index};
            }
            const job=source(str(r.jobId,'Origine'),index),file=job.outputs[index];
            valid(file && accept(file.mime,job.model.id,job.metrics.frames??undefined));
            return {jobId:job.job_id,index,digest:file.sha256};
        };
        if(b.input!==undefined)step.input=read(b.input,(mime,m,frames)=>{
            if(studioType(type))return canUse(type,mime)&&(!(params.startFrame||params.track)||mime===mp4)&&
                (mime!==mp4||!frames||frames>=(params.startFrame??0)+params.frames!);
            if(type==='rig.auto')return mime===glb&&(model.id!=='sprite-rig'||['sprite-extrude','triposr'].includes(m));
            return ['image.edit','mesh.from_image','video.generate'].includes(type)&&mime.startsWith('image/')
                &&(model.id!=='sprite-extrude'||mime===png);
        });
        else valid(!params.startFrame&&!['mesh.from_image','image.edit','rig.auto'].includes(type));
        if(b.auxiliary!==undefined){
            assert(studioType(type),400,'STUDIO_INPUT','Ingressi non compatibili.');
            step.auxiliary={};
            for(const [role,value] of Object.entries(exact(b.auxiliary,[...studioRoles(type)])))
                step.auxiliary[role]=read(value,mime=>role==='material'?mime===png:shotType(type)?mime===png||role!=='overlay'&&mime===mp4:mime===glb);
        }
        if(b.cuts!==undefined){
            assert(shotType(type)&&!step.input&&Array.isArray(b.cuts)&&b.cuts.length>0&&b.cuts.length<=8,400,'STUDIO_CUTS','Indica un solo montaggio.');
            step.cuts=b.cuts.map(raw=>{
                const v=object(raw),frames=integer(v.frames,0,1,240),startFrame=integer(v.startFrame,0,0,3600-frames);
                valid(frames>0);
                return {...read(v,(mime,_,length)=>mime===mp4&&(!length||startFrame+frames<=length),true),frames,startFrame};
            });
            valid(step.cuts.reduce((n,r)=>n+r.frames,0)===params.frames);
        }
        stages.push(step);
    }
    return stages;
}
