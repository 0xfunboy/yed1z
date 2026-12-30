import {hash,assert,object,str} from '../util.ts';
import type {MediaFile,MediaType} from '../media-contracts.ts';

const MiB=1024**2;
const formats: Record<string,string> = {
    png:'image/png', jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',
    npz:'application/x-npz',glb:'model/gltf-binary',mp4:'video/mp4',ogv:'video/ogg',zip:'application/zip'
};
export const requiredOutput:Record<MediaType,string>={
    'image.generate':'png','image.edit':'png','image.texture':'png',
    'mesh.from_image':'glb','rig.auto':'glb','video.generate':'mp4',
    'mesh.prepare':'glb','character.animate':'glb','scene.game':'zip','scene.unreal':'zip','shot.render':'mp4','shot.vfx':'mp4'
};

export function describeFile(name:string, bytes:Buffer, input:boolean):MediaFile {
    const ext=name.split('.').at(-1)!.toLowerCase();
    const prefix=(start:number,length:number)=>bytes.toString('latin1',start,start+length);
    const valid=ext==='png' ? prefix(0,8)==='\x89PNG\r\n\x1a\n' && prefix(12,4)==='IHDR' &&
        bytes.length>40 && prefix(bytes.length-8,4)==='IEND' && bytes.readUInt32BE(16)*bytes.readUInt32BE(20)>0 &&
        bytes.readUInt32BE(16)*bytes.readUInt32BE(20)<=32_000_000 :
        ext==='glb' ? prefix(0,4)==='glTF' && bytes.length>=20 && bytes.readUInt32LE(4)===2 && bytes.readUInt32LE(8)===bytes.length :
        input && ext==='npz' ? prefix(0,4)==='PK\x03\x04' :
        input && ext!=='mp4' ? (ext==='jpg'||ext==='jpeg') && prefix(0,3)==='\xff\xd8\xff' || ext==='webp' && prefix(0,4)==='RIFF' && prefix(8,4)==='WEBP' :
        ext==='mp4' ? prefix(4,4)==='ftyp' : ext==='ogv' ? prefix(0,4)==='OggS' : ext==='zip' && prefix(0,4)==='PK\x03\x04';
    assert(valid && bytes.length<=64*MiB,422,'MEDIA_FORMAT','File multimediale danneggiato o formato non supportato.');
    return {name,mime:formats[ext]!,bytes:bytes.length,sha256:hash(bytes)};
}

export function decodeFile(raw:unknown,input:boolean){
    const value=object(raw);
    const name=str(value.name,'Nome',86);
    assert(/^[a-zA-Z0-9_-]{1,80}\.[a-z0-9]{3,4}$/.test(name),400,'MEDIA_NAME','Nome file non valido.');
    const encoded=str(value.base64,'Contenuto',Math.ceil(64*MiB/3)*4);
    const bytes=Buffer.from(encoded,'base64');
    assert(bytes.toString('base64')===encoded,422,'MEDIA_FORMAT','Codifica del file non valida.');
    return {bytes,file:describeFile(name,bytes,input)};
}
