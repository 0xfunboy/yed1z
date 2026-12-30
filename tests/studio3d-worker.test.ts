import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm,symlink,link,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {zipEntries} from '../src/thread-deliveries.ts';
import {texturedMesh} from '../ops/media/glb.ts';
import {runStudio3d} from '../ops/studio3d/index.ts';
import {readScene} from '../ops/studio3d/read.ts';
import {readSoma} from '../ops/studio3d/soma.ts';
import {encodeScene} from '../ops/studio3d/write.ts';
import {gauge,keeper,prepare} from '../ops/studio3d/model.ts';
import {fitRig,skin} from '../ops/studio3d/rig.ts';
import {type Part} from '../ops/studio3d/types.ts';

const digest=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
async function folder(t:TestContext){
    const dir=await mkdtemp(join(tmpdir(),'studio3d-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    return (...a:string[])=>join(dir,...a);
}
const original=()=>encodeScene({parts:prepare(keeper(),false,1.814),rig:fitRig(1.814)});
function modified(src:Buffer,change:(doc:Record<string,any>)=>void){
    const offset=src.readUInt32LE(12)+20,doc=JSON.parse(src.toString('utf8',20,offset));
    change(doc);
    const json=JSON.stringify(doc),padded=json.padEnd(Math.ceil(json.length/4)*4);
    const b=Buffer.concat([src.subarray(0,20),Buffer.from(padded),src.subarray(offset)]);
    b.writeUInt32LE(b.length,8);b.writeUInt32LE(padded.length,12);
    return b;
}

test('rigid mesh preparation removes degenerate, repeated and unused geometry and preserves surface seams',()=>{
    const input:Part={label:'Plates',surface:{color:[1,.8,0,1],metallic:.1,roughness:.5},
        xyz:[0,0,0, 0,1,1, 1,0,0, 0,0,0, 2,0,0, 2,1,1, 3,0,0, 4,0,0],
        indices:[0,1,2,3,1,2,4,5,6,6,6,6],uv:[]};
    const parts=prepare([input],true);
    assert.deepEqual(parts.map(p=>p.indices.length),[3,3]);
    const roundtrip=readScene(encodeScene({parts},false));
    assert.deepEqual(roundtrip.report.bounds?.size,[3,1,1]);
    assert.deepEqual(roundtrip.parts.map(p=>p.uv.length),[6,6]);
    assert.equal(roundtrip.parts[0].surface.metallic,.1);
    const seam=prepare([{...input,uv:[0,0, 0,1, 1,0, .5,.5, 0,0, 0,1, 1,0, 0,0]}],true);
    assert.equal(seam[0].xyz.length,12);
    assert.throws(()=>prepare([{...input,indices:[0,0,0]}],true));
    assert.throws(()=>prepare(gauge(),false,1.814),/upright/);
});

test('a budgeted game keeps the skeleton, every rigid part, texture coordinates and deterministic geometry',async t=>{
    const f=await folder(t);
    await writeFile(f('job'),JSON.stringify({version:1,task:'game',triangleBudget:2400}));
    const a=await runStudio3d(f('job'),f('a')),b=await runStudio3d(f('job'),f('b'));
    assert.deepEqual(a.files,b.files);
    const prop=readScene(await readFile(f('a','asset.glb'))),body=readScene(await readFile(f('a','character.glb')));
    assert.equal(body.report.bones,21);
    assert.equal(prop.parts.length,12);
    assert.ok(body.report.triangles+prop.report.triangles<=2400);
    assert.ok([...prop.parts,...body.parts].every(p=>p.uv.length*3===p.xyz.length*2));
    await writeFile(f('job'),JSON.stringify({version:1,task:'game',triangleBudget:24001}));
    await assert.rejects(runStudio3d(f('job'),f('c')),/budget/);
});

test('the authored walk keeps each planted ankle at a constant world position across two character sizes',()=>{
    for(const height of [1.55,1.814]){
        const {clips}=fitRig(height),walk=clips[1],scale=height/1.814;
        const angle=(side:string,bone:string,i:number)=>{
            const q=walk.tracks.find(t=>t.bone===side+bone)!.rotations;
            return 2*Math.atan2(q[i*4],q[i*4+3]);
        };
        for(const [side,start] of [['Left',0],['Right',15]] as const){
            for(let i=start;i<=start+15;i++){
                const thigh=angle(side,'UpperLeg',i),leg=thigh+angle(side,'LowerLeg',i);
                const z=-.412*Math.sin(thigh)+.019*Math.cos(thigh)-.361*Math.sin(leg)-.027*Math.cos(leg);
                const y=walk.root!.translations[3*i+1]/scale+.003-.412*Math.cos(thigh)-.019*Math.sin(thigh)-.361*Math.cos(leg)+.027*Math.sin(leg);
                assert.ok(Math.abs((z+1.5*(i-start)*.024-.262)*scale)<.0001);
                assert.ok(Math.abs((y-.12)*scale)<.0001);
                assert.ok(Math.abs(leg+angle(side,'Foot',i))<1e-6);
            }
        }
    }
});

test('each vertex is bound, the humanoid clips round trip and a GLB retarget changes height',async t=>{
    const f=await folder(t),body=original(),read=readScene(body),{bones}=fitRig(1.814);
    assert.equal(read.report.bones,21);
    assert.equal(read.report.skinned,read.report.vertices);
    assert.equal(read.report.images,3);
    assert.deepEqual(read.clips.map(c=>c.name),['Idle','Walk','Turn','Reach']);
    assert.ok(read.clips.every(c=>c.tracks.some(t=>t.rotations.some(v=>Math.abs(v)>.001&&Math.abs(v)<.99))));
    for(const p of read.parts){
        const {joints,weights}=skin(p,bones);
        assert.ok(joints.every(i=>i>=0&&i<bones.length));
        for(let i=0;i<weights.length;i+=4)assert.ok(Math.abs(weights[i]+weights[i+1]-1)<1e-6);
    }
    await writeFile(f('keeper.glb'),body);
    await writeFile(f('job.json'),JSON.stringify({version:1,task:'character',source:'keeper.glb',motion:'keeper.glb',height:1.55}));
    const {report}=await runStudio3d(f('job.json'),f('bound'));
    assert.equal(report.animations,8);
    assert.equal(report.retargeted,4);
    assert.equal(report.sourceHashes.motion,digest(body));
    assert.ok(Math.abs(report.bounds!.size[1]-1.55)<1e-5);
    const result=readScene(await readFile(f('bound','character.glb')));
    assert.deepEqual(result.clips.slice(4).map(c=>c.tracks),read.clips.map(c=>c.tracks));
    await writeFile(f('inspect.json'),JSON.stringify({version:1,task:'inspect',source:'keeper.glb'}));
    const inspection=await runStudio3d(f('inspect.json'),f('audit'));
    assert.deepEqual(inspection.files.map(a=>a.path),['report.json']);
    assert.equal(inspection.report.triangles,read.report.triangles);
});

test('rejects broken GLB geometry, unsupported material references, duplicate tracks and cycles',()=>{
    const body=original();
    for(const change of [
        (d:any)=>{d.meshes[0].primitives[0].mode=1;},
        (d:any)=>{d.images[0].uri='file:///input.png';},
        (d:any)=>{d.accessors[0].count=900001;},
        (d:any)=>{d.nodes[0].children=[0];},
        (d:any)=>{d.nodes[0].translation=[8,9];},
        (d:any)=>{d.animations[0].channels.push(d.animations[0].channels[0]);},
        (d:any)=>{d.meshes[0].primitives[0].extensions={};},
        (d:any)=>{d.materials[0].pbrMetallicRoughness.baseColorFactor=[1,1,1,2];}
    ])assert.throws(()=>readScene(modified(body,change)));
    const copy=Buffer.from(body);
    copy.writeFloatLE(NaN,copy.readUInt32LE(12)+28);
    assert.throws(()=>readScene(copy),/Non-finite/);
    const noBones=readScene(modified(body,d=>{for(const n of d.nodes)n.name='unmapped';}),true);
    assert.throws(()=>fitRig(1.8,noBones.clips),/rotation tracks/);
    const image=Buffer.from(readScene(body).parts[0].surface.png!);
    const start=body.indexOf(image);
    assert.ok(start>=0);
    body[start+40]^=1;
    assert.throws(()=>readScene(body),/checksum/);
});

test('staging rejects traversal, symbolic and hard links, unsupported fields and existing outputs',async t=>{
    const f=await folder(t);
    await writeFile(f('input.glb'),original());
    await symlink('input.glb',f('symbol.glb'));
    for(const settings of [{source:'../input.glb'},{source:'/tmp/x.glb'},{source:'symbol.glb'},{source:'input.npz'},
        {source:'input.glb',command:'exec'},{height:-1},{version:2},{task:'inspect'}]){
        await writeFile(f('job'),JSON.stringify({version:1,task:'asset',...settings}));
        await assert.rejects(runStudio3d(f('job'),f('out')));
    }
    await assert.rejects(stat(f('out')));
    await writeFile(f('job'),JSON.stringify({version:1,task:'asset',source:'input.glb'}));
    await link(f('input.glb'),f('link.glb'));
    await assert.rejects(runStudio3d(f('job'),f('out')));
    await writeFile(f('job'),JSON.stringify({version:1,task:'asset'}));
    const result=await runStudio3d(f('job'),f('out'));
    assert.ok(result.report.primitives>=10);
    await assert.rejects(runStudio3d(f('job'),f('out')));
    assert.equal(digest(await readFile(f('out','asset.glb'))),result.files[0].sha256);
});

test('a local TripoSR-style primitive can carry a supplied swatch through to a playable assembly',async t=>{
    const f=await folder(t),actor=original(),png=readScene(actor).parts[0].surface.png!;
    const source=texturedMesh({positions:[0,0,0,1,0,0,0,1,0],normals:[0,0,1,0,0,1,0,0,1],
        uv:[0,0,1,0,0,1],indices:[0,1,2],min:[0,0,0],max:[1,1,0]},
        {generator:'YED1Z TripoSR v1',name:'TripoSR',material:'TripoSR',resolution:32,png,linear:true,checksum:true});
    await writeFile(f('prop.glb'),source.bytes);
    await writeFile(f('actor.glb'),actor);
    await writeFile(f('material.png'),png);
    await writeFile(f('job'),JSON.stringify({version:1,task:'game',source:'prop.glb',character:'actor.glb',material:'material.png'}));
    const {report}=await runStudio3d(f('job'),f('out'));
    assert.deepEqual(report.material,{width:64,height:64,target:'asset'});
    assert.equal(report.binding,'authored-keeper');
    assert.equal(report.sourceHashes.material,digest(png));
    assert.deepEqual(await readFile(f('out','character.glb')),actor);
    const updated=readScene(await readFile(f('out','asset.glb'))),surface=updated.parts[0].surface;
    assert.equal(updated.report.images,3);
    assert.equal(updated.report.triangles,1);
    assert.ok(surface.ao&&surface.normal&&surface.orm&&surface.png);
    assert.equal(surface.ao,surface.orm);
});

function npy(shape:number[],values:number[],type='<f4'){
    const prefix=Buffer.from('934e554d505901000000','hex');
    const header=Buffer.from(("{'descr': '"+type+"', 'fortran_order': False, 'shape': ("+shape.join(', ')+"), }").padEnd(117,' ')+'\n');
    prefix.writeUInt16LE(header.length,8);
    const data=Buffer.alloc(4*values.length);
    values.forEach((v,i)=>data.writeFloatLE(v,4*i));
    return Buffer.concat([prefix,header,data]);
}
function master(type='<f4',damaged=false){
    const data=Array.from({length:154},(_,i)=>i===77+6?[1,0,0,0,-1,0,0,0,-1]:[1,0,0,0,1,0,0,0,1]).flat();
    if(damaged)data[0]=-1;
    const arrays={
        soma_global_rots:npy([2,77,3,3],data,type),
        soma_root_pos:npy([2,3],[2,1,0,2,1,.1]),
        soma_hip_y:npy([],[1]),fps:npy([],[30]),prompt:Buffer.from('Prompt excluded')
    };
    return Buffer.concat(zipEntries(Object.entries(arrays).map(([field,bytes])=>({archivePath:field+'.npy',bytes}))).chunks);
}

test('SOMA77 numeric master maps world rotations into local joints with root trajectory and no text output',async t=>{
    const f=await folder(t),{bones}=fitRig(1.814),valid=master();
    const [clip]=readSoma(valid,bones);
    assert.equal(clip.tracks.length,21);
    assert.ok(Math.abs(clip.root!.translations[5]-.089)<1e-6);
    assert.deepEqual(clip.tracks.find(track=>track.bone==='Head')!.rotations,[0,0,0,1,1,0,0,0]);
    assert.throws(()=>readSoma(master('|O'),bones),/numeric/);
    assert.throws(()=>readSoma(master('<f4',true),bones),/orientation/);
    const bad=Buffer.from(valid);
    bad[bad.indexOf('NUMPY')+140]^=1;
    assert.throws(()=>readSoma(bad,bones),/checksum/);
    await writeFile(f('motion.npz'),valid);
    await writeFile(f('job'),JSON.stringify({version:1,task:'character',motion:'motion.npz'}));
    const {files,report}=await runStudio3d(f('job'),f('out'));
    assert.equal(report.animations,5);
    assert.equal(report.motionFormat,'SOMA77');
    for(const row of files)assert.ok(!(await readFile(f('out',row.path))).includes('Prompt excluded'));
});

test('the bundled offline worker issues verifiable Godot and browser games with no remote assets',async t=>{
    const f=await folder(t);
    const entry=f('worker.mjs');
    await build({entryPoints:['ops/studio3d/main.ts'],format:'esm',target:'node24',platform:'node',bundle:true,minify:true,outfile:entry});
    await writeFile(f('request'),JSON.stringify({version:1,task:'game'}));
    const run=spawnSync(process.execPath,[entry,'--request',f('request'),'--output',f('delivery')],{encoding:'utf8',timeout:15000});
    assert.equal(run.status,0,run.stderr);
    const receipt=JSON.parse(run.stdout);
    assert.deepEqual(receipt.files.map((r:{path:string})=>r.path),['asset.glb','character.glb','game.zip','index.html','report.json']);
    for(const r of receipt.files){
        const b=await readFile(f('delivery',r.path));
        assert.equal(r.bytes,b.length);
        assert.equal(r.sha256,digest(b));
        if(process.platform!=='win32')assert.equal((await stat(f('delivery',r.path))).mode&0o077,0);
    }
    const zip=await readFile(f('delivery','game.zip'));
    for(const name of ['test.gd','quay.tscn','quay.gd','project.godot','export_presets.cfg'])assert.ok(zip.includes(name));
    const html=await readFile(f('delivery','index.html'),'utf8');
    assert.ok(zip.includes('index.html')&&zip.includes(html));
    assert.doesNotMatch(html,/https?:\/\//);
    const script=html.match(/<script>(.*)<\/script>/s)![1];
    assert.ok(html.includes("script-src 'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
    for(const name of ['asset.glb','character.glb']){
        const glb=await readFile(f('delivery',name));
        assert.ok(html.includes(glb.toString('base64'))&&zip.includes(glb));
        readScene(glb);
    }
});
