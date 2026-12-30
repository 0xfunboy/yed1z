import type {MediaType} from '../../src/media-contracts.ts';

interface Recipe {id:string;it:string;en:string;types:MediaType[];source?:'image'|'plate'|'glb';required?:boolean;exact?:string[]}
export const productions:Recipe[]=[
  {id:'play',it:'Gioco · oggetto, personaggio e scena',en:'Game · prop, character and scene',types:['mesh.prepare','character.animate','scene.game'],source:'glb'},
  {id:'unreal',it:'Unreal Engine · oggetto, personaggio e progetto',en:'Unreal Engine · prop, character and project',types:['mesh.prepare','character.animate','scene.unreal'],source:'glb'},
  {id:'unreal-art',it:'Unreal Engine · progetto con file locali',en:'Unreal Engine · project with local files',types:['scene.unreal'],source:'glb'},
  {id:'concept',it:'Concept · immagine, mesh e materiali',en:'Concept · image, mesh and materials',types:['image.generate','mesh.from_image','mesh.prepare'],exact:['triposr']},
  {id:'prop',it:'Oggetto · mesh da immagine e materiali',en:'Prop · image to mesh and materials',types:['mesh.from_image','mesh.prepare'],exact:['triposr'],source:'image',required:true},
  {id:'sprite',it:'Sprite · sagoma PNG e scheletro',en:'Sprite · PNG silhouette and rig',types:['mesh.from_image','rig.auto'],exact:['sprite-extrude','sprite-rig'],source:'image',required:true},
  {id:'asset',it:'Oggetto · GLB e materiali',en:'Prop · GLB and materials',types:['mesh.prepare'],source:'glb'},
  {id:'character',it:'Personaggio · ossatura e animazioni',en:'Character · skeleton and motion',types:['character.animate'],source:'glb'},
  {id:'shot',it:'Ripresa · camera',en:'Shot · camera',types:['shot.render'],source:'plate'},
  {id:'fx',it:'Effetti · compositing e profondità',en:'VFX · compositing and depth',types:['shot.vfx'],source:'plate'},
  {id:'wan',it:'Video · generazione e montaggio 4 s',en:'Video · generation and editing 4 s',types:['video.generate','shot.vfx'],source:'image'},
  {id:'cut',it:'Video · due clip e montaggio 5 s',en:'Video · two clips and a 5 s edit',types:['video.generate','video.generate','shot.vfx'],source:'image'},
  {id:'image',it:'Immagine · genera',en:'Image · generate',types:['image.generate']},
  {id:'edit',it:'Immagine · modifica',en:'Image · edit',types:['image.edit'],source:'image',required:true},
  {id:'surface',it:'Materiale · texture',en:'Material · texture',types:['image.texture']}
];
interface Offered {modelId:string;name?:string;types:MediaType[];autoDepth?:boolean}
export function chooseModels(available:Offered[],r:Recipe){
  return r.types.map(type=>available.find(m=>m.types.includes(type)&&(!r.exact||!['mesh.from_image','rig.auto'].includes(type)||r.exact.includes(m.modelId))));
}
export function blueprint(r:Recipe,available:Offered[],options:{
  prompt:string;review:boolean;seed?:number;source?:{jobId:string;index:number};camera:string;foreground:string;
  width:number;height:number;frames:number;startFrame:number;master:boolean;autoDepth:boolean;opacity:number;
}){
  const models=chooseModels(available,r);
  const {prompt,seed,source,camera,foreground,width,height,frames,startFrame,master,autoDepth,opacity}=options;
  return r.types.map((type,i)=>{
    const video=type==='video.generate',shot=type.startsWith('shot.'),isCut=r.id==='cut';
    const model=models[i];
    if(!model)throw new Error('Model unavailable');
    const prev={stageId:'step'+i};
    return {id:'step'+(i+1),type,modelId:model.modelId,prompt,review:options.review && i<r.types.length-1,
      ...(seed!==undefined&&{seed:(seed+i)%2147483648}),
      ...(type==='scene.game'||r.id==='unreal'&&i===2?{input:{stageId:'step1'},auxiliary:{character:prev}}:
        isCut&&shot?{cuts:[{stageId:'step1',frames:60},{stageId:'step2',frames:60}]}:
        (r.id==='play'||r.id==='unreal')&&i===1?{}:i===0||video?source&&{input:source}:{input:prev}),
      ...(video&&{width,height,params:{frames:isCut?61:97}}),
      ...(shot&&{width,height,params:{frames:isCut?120:r.id==='wan'?96:frames,startFrame,master,camera,foreground,
        ...(foreground!=='none'&&{opacity,...(autoDepth&&{depth:'auto'})})}})
    };
  });
}
