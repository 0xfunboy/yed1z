import { strict as assert } from 'node:assert';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { encodeSprite, spriteTexture } from '../ops/media/sprite-geometry.ts';

function chunk(name:string, data:Buffer) {
    const bytes=Buffer.alloc(12+data.length);
    bytes.writeUInt32BE(data.length,0);
    bytes.write(name,4);
    data.copy(bytes,8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
    return bytes;
}

// A fully transparent hole and two edges touching the image border.
function fixture() {
    const width=8,height=8;
    const alpha=Uint8Array.from({length:width*height},(_,i)=>{
        const x=i%width,y=Math.floor(i/width);
        return (x<6&&y<6&&!(x>=2&&x<=3&&y>=2&&y<=3)) || (x===6&&y===6) ? 255 : 0;
    });
    const data=Buffer.alloc((width*4+1)*height);
    for (let i=0;i<alpha.length;i++) data.set([20,120,190,alpha[i]],1+i*4+Math.floor(i/width));
    const header=Buffer.alloc(13);
    header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header.set([8,6],8);
    const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(data)),chunk('IEND',Buffer.alloc(0))]);
    return {width,height,alpha,png,resolution:8};
}
function parse(glb:Buffer) {
    const n=glb.readUInt32LE(12);
    const doc=JSON.parse(glb.toString('utf8',20,20+n));
    const binary=glb.subarray(n+28);
    assert.equal(doc.buffers[0].byteLength,binary.length);
    const primitive=doc.meshes[0].primitives[0];
    const read=(index:number)=>{
        const accessor=doc.accessors[index], view=doc.bufferViews[accessor.bufferView];
        assert.equal(view.byteOffset%4,0);
        const start=binary.byteOffset+view.byteOffset;
        const values=accessor.componentType===5121 ? new Uint8Array(binary.buffer,start,view.byteLength)
            : accessor.componentType===5125 ? new Uint32Array(binary.buffer,start,view.byteLength/4)
            : new Float32Array(binary.buffer,start,view.byteLength/4);
        const size=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16} as Record<string,number>)[accessor.type];
        assert.equal(values.length,size*accessor.count);
        return Array.from({length:accessor.count},(_,i)=>Array.from(values.slice(i*size,(i+1)*size)));
    };
    return {doc,attrs:primitive.attributes,faces:read(primitive.indices).flat(),read};
}

test('sprite GLB embeds the texture and encloses both exterior and hole contours with consistently oriented triangles',()=>{
    const source=fixture();
    const {bytes,triangles,bones}=encodeSprite(source);
    assert.equal(bones,null);
    assert.deepEqual(spriteTexture(bytes),{png:source.png,resolution:source.resolution});
    assert.deepEqual(bytes,encodeSprite(source).bytes);
    const {doc,attrs,faces,read}=parse(bytes);
    assert.equal(faces.length,triangles*3);
    assert.equal(doc.images[0].mimeType,'image/png');
    const points=read(attrs.POSITION), uv=read(attrs.TEXCOORD_0), normals=read(attrs.NORMAL);
    assert.equal(points.length,uv.length);
    assert.ok(uv.flat().every(value=>value>=0 && value<=1));
    const edges=new Map<string,number[]>();
    for(let i=0;i<faces.length;i+=3) {
        const ids=faces.slice(i,i+3);
        const [a,b,c]=ids.map(index=>points[index]);
        const [x,y,z]=b.map((v,j)=>v-a[j]), [u,v,w]=c.map((v,j)=>v-a[j]);
        const cross=[y*w-z*v,z*u-x*w,x*v-y*u];
        assert.ok(cross.reduce((sum,value,j)=>sum+value*normals[ids[0]][j],0)>0,'outward winding');
        for(let j=0;j<3;j++) {
            const from=points[ids[j]].join(','), to=points[ids[(j+1)%3]].join(',');
            const key=[from,to].sort().join('/');
            edges.set(key,[...(edges.get(key)??[]),from<to?1:-1]);
        }
    }
    for (const pair of edges.values()) assert.deepEqual(pair.sort(),[-1,1]);
});

test('sprite skin preserves geometry with four linked joints, normalized weights and inverse bind transforms',()=>{
    const source=fixture();
    const raw=encodeSprite(source),rig=encodeSprite(source,true);
    assert.equal(rig.bones,4);
    assert.equal(raw.triangles,rig.triangles);
    const {doc,attrs,read}=parse(rig.bytes);
    const skin=doc.skins[0], matrices=read(skin.inverseBindMatrices);
    assert.deepEqual(skin.joints,[1,2,3,4]);
    let y=0;
    for(const [i,index] of skin.joints.entries()) {
        const joint=doc.nodes[index];
        y+=joint.translation[1];
        assert.ok(Math.abs(y+matrices[i][13])<1e-6);
        if(i<3)assert.deepEqual(joint.children,[index+1]);
    }
    assert.ok(read(attrs.JOINTS_0).flat().every(index=>index>=0&&index<4));
    for(const weights of read(attrs.WEIGHTS_0))assert.ok(Math.abs(weights.reduce((a,b)=>a+b,0)-1)<1e-6);
    assert.throws(()=>spriteTexture(rig.bytes));
    assert.throws(()=>spriteTexture(raw.bytes.subarray(0,-1)));
    assert.throws(()=>encodeSprite({...source,alpha:source.alpha.fill(255)}));
});
