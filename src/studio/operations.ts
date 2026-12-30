import type {MediaType,MediaJob} from '../media-contracts.ts';
import {assert,integer,object} from '../util.ts';

export const studioTypes=['mesh.prepare','character.animate','scene.game','scene.unreal','shot.render','shot.vfx'] as const;
export type StudioType=typeof studioTypes[number];
export const cpuGroup='studio:finishing';
export function studioType(t:MediaType):t is StudioType{return studioTypes.some(x=>x===t);}
export const shotType=(t:MediaType)=>t==='shot.render'||t==='shot.vfx';
export const taskOf:Record<StudioType,string>={
    'mesh.prepare':'asset','character.animate':'character','scene.game':'game','scene.unreal':'unreal','shot.render':'shot','shot.vfx':'vfx'
};
export const studioId=(t:StudioType)=>'studio-'+taskOf[t];
export function canUse(t:StudioType,mime:string){
    return shotType(t)?['image/png','image/jpeg','video/mp4'].includes(mime):mime==='model/gltf-binary';
}
export function finishingParams(type:StudioType,b:Record<string,unknown>,prompt:string):MediaJob['params']{
    const p=b.params===undefined?{}:object(b.params);
    const shot=shotType(type);
    const supported=shot?['frames','camera','foreground','startFrame','master','opacity','foregroundDepth','effectStart','effectEnd','depth','mask','key','track']:['triangleBudget',...(type==='mesh.prepare'?[]:['actorHeight'])];
    assert(Object.keys(p).every(k=>supported.includes(k)),400,'STUDIO_PARAMS','Parametri non supportati per questa fase.');
    if(!shot){
        assert(b.width===undefined&&b.height===undefined,400,'STUDIO_SIZE','Le dimensioni in pixel si applicano solo a immagini e video.');
        assert(p.actorHeight===undefined || typeof p.actorHeight==='number' && p.actorHeight>=1.4 && p.actorHeight<=2.1,400,'STUDIO_HEIGHT','Altezza tra 1,4 e 2,1 metri.');
        return {prompt,width:0,height:0,...(p.triangleBudget!==undefined&&{triangleBudget:integer(p.triangleBudget,0,512,type==='scene.game'||type==='scene.unreal'?24000:300000)}),
            ...(p.actorHeight!==undefined&&{actorHeight:p.actorHeight})};
    }
    const width=integer(b.width,512,256,1280),height=integer(b.height,320,256,720);
    assert(width%16===0&&height%16===0,400,'STUDIO_SIZE','Usa multipli di 16 fino a 1280 × 720.');
    const aux=b.auxiliary===undefined?{}:object(b.auxiliary);
    const camera=p.camera===undefined?(b.input||b.inputJobId||b.cuts||b.inputs||b.attachmentId?'locked':'push'):p.camera,foreground=p.foreground===undefined?(aux.overlay?'none':'leaf'):p.foreground;
    assert((camera==='locked'||camera==='push'||camera==='pan')&&(foreground==='leaf'||foreground==='none')
        &&(p.master===undefined||typeof p.master==='boolean'),400,'STUDIO_EDIT','Controlla camera, primo piano e master.');
    const frames=integer(p.frames,96,24,240),startFrame=integer(p.startFrame,0,0,3599);
    const effectStart=integer(p.effectStart,0,0,frames-1),effectEnd=integer(p.effectEnd,frames,effectStart+1,frames);
    const fraction=(v:unknown)=>typeof v==='number' && Number.isFinite(v) && v>=0 && v<=1;
    assert((!b.cuts||!startFrame)&&startFrame+frames<=3600&&(!aux.overlay||foreground==='none')&&
        (fraction(p.opacity)||p.opacity===undefined)&&(fraction(p.foregroundDepth)||p.foregroundDepth===undefined),
        400,'STUDIO_EDIT','Controlla durata e livelli del compositing.');
    const effects=foreground==='leaf'||!!aux.overlay;
    assert(effects||(!aux.depth && !aux.mask && !['opacity','foregroundDepth','effectStart','effectEnd'].some(k=>k in p)),
        400,'STUDIO_EDIT','Gli effetti richiedono un primo piano.');
    let key:MediaJob['params']['key'],track:MediaJob['params']['track'];
    assert(p.depth===undefined||p.depth==='auto'&&effects&&!aux.depth,400,'STUDIO_DEPTH','Scegli una sola sorgente di profondità.');
    assert(p.mask===undefined||p.mask==='auto'&&aux.overlay&&!aux.mask,400,'STUDIO_MASK','Serve un livello in primo piano e nessuna maschera manuale.');
    if(p.key!==undefined){
        const k=object(p.key),tolerance=k.tolerance===undefined?.16:k.tolerance,softness=k.softness===undefined?.12:k.softness;
        assert(aux.overlay&&typeof k.rgb==='string'&&/^#[a-fA-F0-9]{6}$/.test(k.rgb)&&fraction(tolerance)&&fraction(softness)
            &&typeof tolerance==='number'&&typeof softness==='number'&&softness>0&&softness+tolerance<=1&&
            Object.keys(k).every(field=>['rgb','tolerance','softness'].includes(field)),400,'STUDIO_KEY','Controlla colore e soglia del ritaglio.');
        key={rgb:k.rgb,tolerance,softness};
    }
    if(p.track!==undefined){
        const t=object(p.track);
        assert(aux.overlay&&camera==='locked'&&!b.cuts&&t.x!==undefined&&t.y!==undefined&&Object.keys(t).every(k=>['x','y','radius'].includes(k)),
            400,'STUDIO_TRACK','Seleziona un punto su una sola ripresa fissa.');
        track={x:integer(t.x,8,8,width-9),y:integer(t.y,8,8,height-9),radius:integer(t.radius,8,1,16)};
    }
    return {prompt,width,height,frames,startFrame,camera,foreground,master:p.master===true,key,track,...(p.mask==='auto'&&{mask:'auto' as const}),...(p.depth==='auto'&&{depth:'auto' as const}),
        ...(effects&&{effectStart,effectEnd,opacity:Number(p.opacity??1),foregroundDepth:Number(p.foregroundDepth??.72)})};
}
export function studioRoles(type:StudioType) {
    if(shotType(type))return ['mask','depth','overlay'] as const;
    if(type==='scene.game'||type==='scene.unreal')return ['character','motion','material'] as const;
    if(type==='character.animate')return ['motion','material'] as const;
    return ['material'] as const;
}
