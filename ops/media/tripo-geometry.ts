import {type Geometry,texturedMesh} from './glb.ts';

function expect(ok:unknown):asserts ok {
    if (!ok) throw Error('Unsupported or empty TripoSR mesh');
}

/** Deliberately limited to the packed buffers emitted by the pinned trimesh
 * exporter. It never follows a URI or loads a user-supplied mesh. */
function readGlb(glb:Buffer) {
    expect(glb.length>=48 && glb.length<=64*1024**2 && glb.readUInt32LE(0)===0x46546c67 &&
        glb.readUInt32LE(4)===2 && glb.readUInt32LE(8)===glb.length && glb.readUInt32LE(16)===0x4e4f534a);
    const bin=28+glb.readUInt32LE(12);
    expect(bin<=glb.length && bin<=65536 && bin%4===0 &&
        glb.readUInt32LE(bin-8)===glb.length-bin && glb.readUInt32LE(bin-4)===0x004e4942);
    const doc=JSON.parse(glb.toString('utf8',20,bin-8));
    const primitive=doc?.meshes?.[0]?.primitives?.[0];
    expect(doc.asset?.version==='2.0' && doc.buffers?.length===1 && doc.buffers[0].byteLength===glb.length-bin &&
        !doc.buffers[0].uri && primitive && !primitive.extensions && (primitive.mode??4)===4 &&
        doc.meshes.length===1 && doc.meshes[0].primitives.length===1);
    function block(id:number,type:string,component:number,width:number) {
        const attr=doc.accessors[id], view=doc.bufferViews[attr.bufferView];
        const offset=view.byteOffset??0;
        expect(attr.type===type && attr.componentType===component && !attr.sparse && !attr.byteOffset &&
            view.buffer===0 && !view.byteStride && !view.extensions &&
            Number.isSafeInteger(offset) && offset>=0 && offset%4===0 &&
            Number.isSafeInteger(attr.count) && attr.count>0 && attr.count<=600000 &&
            view.byteLength===attr.count*width && bin+offset+view.byteLength<=glb.length);
        const bytes=glb.subarray(bin+offset,bin+offset+view.byteLength);
        return bytes.byteOffset%4===0 ? bytes : Buffer.from(bytes);
    }
    return {doc,primitive,block,bin};
}

function readScene(glb:Buffer) {
    const {primitive,block}=readGlb(glb);
    const verts=block(primitive.attributes.POSITION,'VEC3',5126,12);
    const colors=block(primitive.attributes.COLOR_0,'VEC4',5121,4);
    const faces=block(primitive.indices,'SCALAR',5125,4);
    const coords=new Float32Array(verts.buffer,verts.byteOffset,verts.byteLength/4);
    const indices=new Uint32Array(faces.buffer,faces.byteOffset,faces.byteLength/4);
    expect(coords.length===colors.length*3/4 && indices.length%3===0 &&
        indices.every(i=>i<coords.length/3) && coords.every(v=>Number.isFinite(v) && Math.abs(v)<=1));
    return {coords,colors,indices};
}

const generator='YED1Z TripoSR v1';
export function tripoMesh(mesh:Geometry,png:Buffer,resolution:number,rigged=false) {
    return texturedMesh(mesh,{generator,name:'TripoSR',material:'TripoSR',png,resolution,linear:true,checksum:true,rigged});
}

/** The coordinator separately verifies owner, conversation and artifact
 * digest. Also require this worker's exact static layout and binary digest
 * before using a previous TripoSR result to build a simple vertical skin. */
export function rigTripo(glb:Buffer) {
    const {doc,bin,block}=readGlb(glb);
    const resolution=doc.asset?.extras?.resolution,texture=doc.bufferViews?.[0];
    expect(doc.asset.generator===generator && !doc.skins && Number.isSafeInteger(resolution) &&
        resolution>=32 && resolution<=192 && texture?.buffer===0 && texture.byteOffset===0 &&
        Number.isSafeInteger(texture.byteLength) && texture.byteLength>=40 && texture.byteLength<=16*1024**2);
    const png=glb.subarray(bin,bin+texture.byteLength);
    const asFloat=(bytes:Buffer)=>new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    const positions=asFloat(block(0,'VEC3',5126,12)),normals=asFloat(block(1,'VEC3',5126,12));
    const uv=asFloat(block(2,'VEC2',5126,8)),bytes=block(3,'SCALAR',5125,4);
    const indices=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    const side=Math.ceil(Math.sqrt(indices.length/3)),size=side*Math.min(8,Math.floor(2048/side));
    expect(indices.length%3===0 && indices.length*3===positions.length && normals.length===positions.length &&
        uv.length===2*indices.length && indices.every((id,i)=>id===i) && uv.every(v=>v>=0&&v<=1) &&
        normals.every(v=>v>=-1&&v<=1) && positions.every(v=>v>=-1&&v<=2) &&
        png.toString('hex',0,8)==='89504e470d0a1a0a' && png.toString('ascii',12,16)==='IHDR' &&
        png.readUInt32BE(16)===size && png.readUInt32BE(20)===size);
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for (let i=0;i<positions.length;i++) {
        const d=i%3;
        min[d]=Math.min(min[d],positions[i]); max[d]=Math.max(max[d],positions[i]);
    }
    const mesh={positions,normals,uv,indices,min,max};
    expect(min[1]===0 && max[1]>0 && tripoMesh(mesh,png,resolution).bytes.equals(glb));
    return tripoMesh(mesh,png,resolution,true);
}

/** Bake the three predicted colors per face into a padded triangular tile.
 * The UVs hit texel centres and the sampler uses linear filtering without
 * mipmaps so unrelated faces never bleed into each other. */
export function tripoAtlas(glb:Buffer):{mesh:Geometry;rgb:Buffer;size:number} {
    const {coords,colors,indices}=readScene(glb);
    const smooth=new Float64Array(coords.length);
    const faces:number[]=[];
    let volume=0;
    for (let i=0;i<indices.length;i+=3) {
        const a=3*indices[i], b=3*indices[i+1], c=3*indices[i+2];
        const x=coords[b]-coords[a], y=coords[b+1]-coords[a+1], z=coords[b+2]-coords[a+2];
        const u=coords[c]-coords[a], v=coords[c+1]-coords[a+1], w=coords[c+2]-coords[a+2];
        const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
        if (nx*nx+ny*ny+nz*nz<1e-24) continue;
        volume+=coords[a]*nx+coords[a+1]*ny+coords[a+2]*nz;
        faces.push(i);
        for (const id of [a,b,c]) {
            smooth[id]+=nx; smooth[id+1]+=ny; smooth[id+2]+=nz;
        }
    }
    expect(faces.length && Math.abs(volume)>1e-10);
    const count=3*faces.length;
    const positions=new Float32Array(count*3),normals=new Float32Array(count*3),uv=new Float32Array(count*2);
    const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
    const side=Math.ceil(Math.sqrt(faces.length)), tile=Math.min(8,Math.floor(2048/side));
    const size=tile*side, rgb=Buffer.alloc(3*size*size);
    for (const [face,i] of faces.entries()) {
        const ids=volume>0 ? [indices[i],indices[i+1],indices[i+2]] : [indices[i],indices[i+2],indices[i+1]];
        const left=face%side*tile,top=Math.floor(face/side)*tile;
        for (let j=0;j<3;j++) {
            const src=3*ids[j],dest=face*3+j;
            const length=Math.hypot(smooth[src],smooth[src+1],smooth[src+2]);
            // The TripoSR camera uses +X towards the viewer and +Z up.
            // Rotate to glTF's +Y up, +Z towards the viewer.
            for(let d=0;d<3;d++) {
                const index=src+(d+1)%3, value=coords[index];
                positions[dest*3+d]=value;
                normals[dest*3+d]=length ? (smooth[index]*Math.sign(volume)/length || 0) : Number(d===1);
                min[d]=Math.min(min[d],value);
                max[d]=Math.max(max[d],value);
            }
            uv[2*dest]=(left+1.5+(j===1?tile-3:0))/size;
            uv[2*dest+1]=(top+1.5+(j===2?tile-3:0))/size;
        }
        for(let y=0;y<tile;y++) for(let x=0;x<tile;x++) {
            const u=Math.min(1,Math.max(0,(x-1)/(tile-3))),v=Math.min(1,Math.max(0,(y-1)/(tile-3)));
            const at=3*((top+y)*size+left+x);
            for (let channel=0;channel<3;channel++) {
                const color=colors[4*ids[0]+channel]*(1-u-v)+colors[4*ids[1]+channel]*u+colors[4*ids[2]+channel]*v;
                rgb[at+channel]=Math.max(0,Math.min(255,Math.round(color)));
            }
        }
    }
    for(let i=1;i<positions.length;i+=3) positions[i]-=min[1];
    max[1]=Math.fround(max[1]-min[1]); min[1]=0;
    return {mesh:{positions,normals,uv,indices:Uint32Array.from({length:count},(_,i)=>i),min,max},rgb,size};
}
