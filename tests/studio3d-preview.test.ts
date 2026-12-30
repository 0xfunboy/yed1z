import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitRig} from '../ops/studio3d/rig.ts';
import {encodeScene} from '../ops/studio3d/write.ts';
import {readScene} from '../ops/studio3d/read.ts';
import {gauge,keeper,prepare} from '../ops/studio3d/model.ts';
import {meshGeometry} from '../web/chat/mesh-preview.ts';

const preview=(bytes:Buffer)=>meshGeometry(bytes.toString('base64'),bytes.length);
test('Studio preview places all twelve rigid pivots and preserves base colors',()=>{
    const glb=encodeScene({parts:prepare(gauge(),true)});
    const {parts,report}=readScene(glb),mesh=preview(glb);
    assert.equal(mesh.indices.length,report.triangles*3);
    assert.equal(mesh.vertices.length,report.vertices*3);
    assert.equal(mesh.colors!.length,report.triangles);
    assert.equal(new Set(mesh.colors).size,3);
    const {high,low,size}=report.bounds!;
    const expected=parts.flatMap(p=>p.xyz.map((x,i)=>(2*x-high[i%3]-low[i%3])/Math.max(...size)));
    assert.ok(mesh.vertices.every((x,i)=>Math.abs(x-expected[i])<1e-5));
    assert.equal(mesh.playback,undefined);
});

test('the local player samples animated joints and rejects unsupported bindings',()=>{
    const glb=encodeScene({parts:prepare(keeper(),false,1.814),rig:fitRig(1.814)});
    const {vertices,playback}=preview(glb);
    assert.ok(playback);
    assert.deepEqual(playback.clips.map(c=>c.name),['Idle','Walk','Turn','Reach']);
    assert.ok(playback.sample(0,0).every((x,i)=>Math.abs(x-vertices[i])<1e-5));
    assert.ok(playback.sample(1,.2).some((x,i)=>Math.abs(x-vertices[i])>.1));
    assert.ok(playback.sample(2,1).every(Number.isFinite));
    assert.throws(()=>playback.sample(10,0));
    const broken=Buffer.from(glb),len=broken.readUInt32LE(12);
    const doc=JSON.parse(broken.toString('utf8',20,len+20));
    const index=doc.meshes[0].primitives.at(-1).attributes.JOINTS_0;
    broken[len+28+doc.bufferViews[doc.accessors[index].bufferView].byteOffset]=21;
    assert.throws(()=>preview(broken));
});
