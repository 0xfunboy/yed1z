import assert from 'node:assert/strict';
import test from 'node:test';
import {tripoAtlas,tripoMesh,rigTripo} from '../ops/media/tripo-geometry.ts';

// The same packed triangle buffers exported by TripoSR's trimesh release.
// Four colored corners of a tetrahedron, plus one degenerate triangle.
const colors=Buffer.from([220,40,50,255, 50,170,80,255, 20,70,200,255, 180,150,20,255]);
const faces=[0,2,1, 0,1,3, 0,3,2, 1,2,3, 0,1,1];
function fixture(reversed=false) {
    const raw=reversed ? faces.map((v,i)=>i%3===0?v:faces[i+(i%3===1?1:-1)]) : faces;
    const vertices=Buffer.from(new Float32Array([0,0,0, 0.6,0,0, 0,0.5,0, 0,0,0.4]).buffer);
    const indices=Buffer.from(Uint32Array.from(raw).buffer);
    const binary=Buffer.concat([indices,vertices,colors]);
    const json=JSON.stringify({
        asset:{version:'2.0'},meshes:[{primitives:[{attributes:{POSITION:1,COLOR_0:2},indices:0,mode:4}]}],
        accessors:[
            {componentType:5125,type:'SCALAR',count:raw.length,bufferView:0},
            {componentType:5126,type:'VEC3',count:4,bufferView:1},
            {componentType:5121,type:'VEC4',count:4,bufferView:2,normalized:true}
        ],
        buffers:[{byteLength:binary.length}],bufferViews:[
            {buffer:0,byteOffset:0,byteLength:indices.length},
            {buffer:0,byteOffset:indices.length,byteLength:vertices.length},
            {buffer:0,byteOffset:indices.length+vertices.length,byteLength:colors.length}
        ]
    });
    const length=Math.ceil(json.length/4)*4;
    return Buffer.concat([Buffer.from(Uint32Array.from([0x46546c67,2,length+28+binary.length,length,0x4e4f534a]).buffer),
        Buffer.from(json.padEnd(length)),Buffer.from(Uint32Array.from([binary.length,0x004e4942]).buffer),binary]);
}

test('TripoSR vertex colors bake to the correct UV samples with consistent winding and Y up',()=>{
    const {mesh,size,rgb}=tripoAtlas(fixture());
    assert.deepEqual(tripoAtlas(fixture(true)),{mesh,size,rgb});
    assert.deepEqual(mesh.max,[0.5,Math.fround(0.4),Math.fround(0.6)]);
    assert.equal(mesh.indices.length,12);
    for(let i=0;i<mesh.indices.length;i++) {
        const x=Math.floor(mesh.uv[2*i]*size), y=Math.floor(mesh.uv[2*i+1]*size);
        const offset=3*(y*size+x);
        assert.deepEqual(rgb.subarray(offset,offset+3),colors.subarray(faces[i]*4,faces[i]*4+3));
        const normals=Array.from(mesh.normals).slice(i*3,i*3+3);
        assert.ok(Math.abs(Math.hypot(...normals)-1)<1e-6);
    }
});

test('TripoSR mesh conversion rejects invalid buffers, non-finite vertices and out-of-range indices',()=>{
    const bytes=fixture(),start=28+bytes.readUInt32LE(12);
    assert.throws(()=>tripoAtlas(bytes.subarray(0,-1)));
    bytes.writeUInt32LE(100,start);
    assert.throws(()=>tripoAtlas(bytes));
    bytes.writeUInt32LE(0,start);
    bytes.writeFloatLE(NaN,start+faces.length*4);
    assert.throws(()=>tripoAtlas(bytes));
});

test('only a canonical TripoSR result can be skinned and it retains the mesh and texture',()=>{
    const {mesh}=tripoAtlas(fixture());
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAGUlEQVQokWMo2NpDEmIY1bB1NJQKhmvSAAAV6bEQGhA6yAAAAABJRU5ErkJggg==','base64');
    const raw=tripoMesh(mesh,png,110);
    const rigged=rigTripo(raw.bytes);
    assert.equal(rigged.triangles,raw.triangles);
    assert.equal(rigged.bones,4);
    const bin=28+rigged.bytes.readUInt32LE(12);
    assert.deepEqual(rigged.bytes.subarray(bin,bin+png.length),png);
    const doc=JSON.parse(rigged.bytes.toString('utf8',20,bin-8));
    assert.deepEqual(doc.skins[0].joints,[1,2,3,4]);
    assert.equal(doc.nodes[0].skin,0);
    assert.equal(doc.meshes[0].primitives[0].attributes.WEIGHTS_0,5);
    assert.throws(()=>rigTripo(rigged.bytes));
    raw.bytes[28+raw.bytes.readUInt32LE(12)+50]^=1;
    assert.throws(()=>rigTripo(raw.bytes));
});
