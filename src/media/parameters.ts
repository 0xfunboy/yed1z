import type {MediaType,MediaJob} from '../media-contracts.ts';
import {assert,object,str,integer} from '../util.ts';
import {studioType,finishingParams} from '../studio/operations.ts';

export function paramsFor(b:Record<string,unknown>,type:MediaType):MediaJob['params'] {
    const prompt=str(b.prompt,'Descrizione',4000).trim(), p=b.params===undefined?{}:object(b.params);
    const texture=type==='image.texture',video=type==='video.generate';
    assert(prompt.length>0 && !prompt.includes('\0'),400,'MEDIA_PROMPT','Indica una descrizione.');
    if(studioType(type))return finishingParams(type,b,prompt);
    assert(!['camera','foreground','startFrame','master','track','key','depth','mask','triangleBudget','actorHeight','opacity','foregroundDepth','effectStart','effectEnd'].some(k=>k in p),400,'STUDIO_PARAMS','Parametri riservati allo Studio.');
    assert((p.target_polygons===undefined||type==='mesh.from_image') && (p.views===undefined || type.startsWith('image.')) &&
        (p.steps===undefined || type.startsWith('image.') || video),400,'MEDIA_PARAMS','Parametri incompatibili con il lavoro.');
    const width=integer(b.width,texture?integer(b.height,1024,256,2048):video?512:1024,256,2048);
    const height=integer(b.height,texture?width:video?320:1024,256,2048);
    assert(width%16===0 && height%16===0 && (!texture || width===height && [256,512,1024,2048].includes(width)),
        400,'MEDIA_SIZE','Usa multipli di 16, per le texture un lato di 256, 512, 1024 o 2048.');
    const params:MediaJob['params']={prompt,width,height};
    if(p.steps!==undefined)params.steps=integer(p.steps,4,1,50);
    assert(p.frames===undefined||video,400,'MEDIA_FRAMES','I fotogrammi si applicano ai video.');
    if(video){
        params.frames=integer(p.frames,49,49,117);
        assert(params.frames%4===1,400,'MEDIA_FRAMES','Scegli da 49 a 117 fotogrammi a passi di quattro.');
        params.steps??=20;
        assert(width%32===0 && height%32===0 && width*height<=1280*720,400,'MEDIA_VIDEO_SIZE','Per i video usa multipli di 32 fino a 1280 × 720 pixel.');
    }
    if(p.views!==undefined)params.views=integer(p.views,1,1,4);
    assert(!texture||!params.views||params.views===1,400,'MEDIA_VIEWS','Richiedi una texture per volta.');
    if(p.target_polygons!==undefined)params.target_polygons=integer(p.target_polygons,5000,100,1000000);
    if(p.export!==undefined) {
        assert(type==='video.generate' && Array.isArray(p.export) && p.export.every(v=>v==='ogv'||v==='zip'),400,'MEDIA_EXPORT','Scegli ogv o zip.');
        params.export=[...new Set<string>(p.export)];
        assert(!params.export.includes('zip') || width*height*(params.frames??49)<=16_900_000,400,'MEDIA_ZIP','Per esportare i fotogrammi ZIP riduci la durata o la risoluzione.');
    }
    return params;
}
