import {release} from 'node:os';
import sharp from 'sharp';
import type {WorkerPayload} from '../../src/media/worker.ts';
import {encodeSprite,spriteTexture} from './sprite-geometry.ts';
import {rigTripo} from './tripo-geometry.ts';

/** Procedural CPU tool. It deliberately cannot reconstruct hidden geometry
 * or infer anatomical joints. Only unmodified outputs can be auto-skinned. */
export async function makeSprite(request:WorkerPayload, signal:AbortSignal) {
    signal.throwIfAborted();
    const rigged=request.type==='rig.auto';
    if ((rigged ? request.modelId!=='sprite-rig' : request.type!=='mesh.from_image'||request.modelId!=='sprite-extrude') ||
        request.inputs.length!==1) throw Error('Expected a single sprite input');
    const input=Buffer.from(request.inputs[0].base64,'base64');
    if (input.length>64*1024**2) throw Error('Sprite input too large');
    if (rigged && request.inputs[0].name==='mesh.glb') {
        const {bytes,triangles,bones}=rigTripo(input);
        return {outputs:[{name:'mesh-rig.glb',base64:bytes.toString('base64')}],
            metrics:{peak_vram_mb:null,triangles,bones},host:{gpu:'CPU',driver:'Linux '+release(),cuda:null}};
    }
    const polygonTarget=request.params.target_polygons ?? 16000;
    if (!Number.isSafeInteger(polygonTarget) || polygonTarget<100 || polygonTarget>1_000_000) throw Error('Invalid triangle target');
    const source=rigged ? spriteTexture(input) : undefined;
    const resolution=source?.resolution ?? Math.min(128,Math.max(8,Math.floor(Math.sqrt(polygonTarget/4))));
    const decoded=sharp(source?.png ?? input,{limitInputPixels:32_000_000,failOn:'error'});
    const meta=await decoded.metadata();
    if (meta.format!=='png' || !meta.hasAlpha || (meta.pages??1)!==1) throw Error('Expected one transparent PNG');
    signal.throwIfAborted();
    // Normalize once and omit ancillary metadata. Preserve the exact texture
    // when rebuilding the same silhouette for skinning.
    const png=source?.png ?? await decoded.rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true})
        .toColourspace('srgb').png().toBuffer();
    const {data:alpha,info}=await sharp(png,{limitInputPixels:2048**2,failOn:'error'})
        .resize({width:resolution,height:resolution,fit:'inside',withoutEnlargement:true})
        .extractChannel('alpha').raw().toBuffer({resolveWithObject:true});
    signal.throwIfAborted();
    const sprite={png,alpha,resolution,width:info.width,height:info.height};
    if (rigged && !encodeSprite(sprite).bytes.equals(input)) throw Error('Unrecognized sprite GLB');
    const {bytes,triangles,bones}=encodeSprite(sprite,rigged);
    signal.throwIfAborted();
    return {outputs:[{name:rigged?'sprite-rig.glb':'sprite.glb',base64:bytes.toString('base64')}],
        metrics:{peak_vram_mb:null,triangles,bones},host:{gpu:'CPU',driver:'Linux '+release(),cuda:null}};
}
