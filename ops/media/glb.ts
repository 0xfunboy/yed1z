import {createHash} from 'node:crypto';

const maxBytes=64*1024**2;
const aligned=(size:number)=>Math.ceil(size/4)*4;

export interface Geometry {
    positions:ArrayLike<number>; normals:ArrayLike<number>; uv:ArrayLike<number>; indices:ArrayLike<number>;
    min:number[]; max:number[];
}

/** One self-contained glTF 2.0 triangle mesh with an embedded base color map.
 * Objects at floor level may also request a four-joint chain on the Y axis. */
export function texturedMesh(mesh:Geometry,source:{
    generator:string; name:string; material:string; png:Buffer; resolution:number; rigged?:boolean; linear?:boolean;
    checksum?:boolean;
}) {
    const {positions,normals,uv,indices,min,max}=mesh;
    const {generator,rigged}=source;
    const bufferViews:Record<string,number>[]=[],accessors:Record<string,unknown>[]=[];
    const parts:Buffer[]=[];
    let size=0;
    function view(bytes:Buffer,target?:number) {
        const index=bufferViews.length;
        bufferViews.push({buffer:0,byteOffset:size,byteLength:bytes.length,...(target && {target})});
        const padded=aligned(bytes.length);
        parts.push(bytes,Buffer.alloc(padded-bytes.length));
        size+=padded;
        return index;
    }
    function attribute(values:Float32Array|Uint8Array|Uint32Array,count:number,type:string,target?:number,bounds?:object) {
        const bufferView=view(Buffer.from(values.buffer,values.byteOffset,values.byteLength),target);
        const componentType=values instanceof Float32Array ? 5126 : values instanceof Uint32Array ? 5125 : 5121;
        accessors.push({bufferView,componentType,count,type,...bounds});
        return accessors.length-1;
    }
    const texture=view(source.png), count=positions.length/3;
    const attributes:Record<string,number>={
        POSITION:attribute(Float32Array.from(positions),count,'VEC3',34962,{min,max}),
        NORMAL:attribute(Float32Array.from(normals),count,'VEC3',34962),
        TEXCOORD_0:attribute(Float32Array.from(uv),count,'VEC2',34962)
    };
    const primitive={attributes,indices:attribute(Uint32Array.from(indices),indices.length,'SCALAR',34963),material:0};
    const nodes:Record<string,unknown>[]=[{mesh:0,name:source.name,...(rigged && {skin:0})}];
    const skins:Record<string,unknown>[]=[];
    if (rigged) {
        const joints=[1,2,3,4], step=max[1]/(joints.length-1);
        const boneIds=new Uint8Array(count*4), weights=new Float32Array(count*4);
        for (let i=0;i<count;i++) {
            const level=Math.min(joints.length-1,positions[i*3+1]/step);
            const lower=Math.min(joints.length-2,Math.floor(level)), fraction=level-lower;
            boneIds.set([lower,lower+1],i*4);
            weights.set([1-fraction,fraction],i*4);
        }
        attributes.JOINTS_0=attribute(boneIds,count,'VEC4',34962);
        attributes.WEIGHTS_0=attribute(weights,count,'VEC4',34962);
        const matrices=new Float32Array(joints.length*16);
        joints.forEach((joint,i)=>{
            nodes.push({name:source.material+' joint '+joint,translation:[0,i===0 ? 0 : step,0],
                ...(i+1<joints.length && {children:[joints[i+1]]})});
            matrices.set([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,-i*step,0,1],i*16);
        });
        skins.push({joints,skeleton:1,inverseBindMatrices:attribute(matrices,joints.length,'MAT4')});
    }
    const extras:{resolution:number;sha256?:string}={resolution:source.resolution};
    if (source.checksum) {
        const digest=createHash('sha256');
        for (const part of parts) digest.update(part);
        extras.sha256=digest.digest('hex');
    }
    const json=Buffer.from(JSON.stringify({
        asset:{version:'2.0',generator,extras},
        scene:0,scenes:[{nodes:rigged?[0,1]:[0]}],nodes,...(rigged && {skins}),
        meshes:[{primitives:[primitive]}],accessors,bufferViews,buffers:[{byteLength:size}],
        images:[{bufferView:texture,mimeType:'image/png'}],
        samplers:[{wrapS:33071,wrapT:33071,...(source.linear&&{minFilter:9729,magFilter:9729})}],textures:[{source:0,sampler:0}],
        materials:[{name:source.material,pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:0.9}}]
    }));
    const prefix=Buffer.alloc(20+aligned(json.length)+8,32);
    if (prefix.length+size > maxBytes) throw Error('Mesh too large');
    prefix.writeUInt32LE(0x46546c67,0);
    prefix.writeUInt32LE(2,4);
    prefix.writeUInt32LE(prefix.length+size,8);
    prefix.writeUInt32LE(aligned(json.length),12);
    prefix.writeUInt32LE(0x4e4f534a,16);
    json.copy(prefix,20);
    prefix.writeUInt32LE(size,prefix.length-8);
    prefix.writeUInt32LE(0x004e4942,prefix.length-4);
    return {bytes:Buffer.concat([prefix,...parts]),triangles:indices.length/3,bones:rigged?4:null};
}
