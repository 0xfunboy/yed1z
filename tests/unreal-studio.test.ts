import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runStudio3d} from '../ops/studio3d/index.ts';
import {unrealZip,verifyUnrealZip} from '../ops/studio3d/unreal/index.ts';
import {zipEntries} from '../src/thread-deliveries.ts';
import {hash} from '../src/util.ts';
import {requestedMediaOutput} from '../src/shared/intent.ts';
import {verifiedMedia} from '../src/orchestration/delivery.ts';
import {readStudioManifest,studioWrite} from '../src/studio/gateway.ts';
import {blueprint,productions} from '../web/chat/production-recipes.ts';
import {readSteps} from '../src/studio/plan-schema.ts';
import {fitRig} from '../ops/studio3d/rig.ts';
import {keeper,prepare} from '../ops/studio3d/model.ts';
import {encodeScene} from '../ops/studio3d/write.ts';
import {readScene} from '../ops/studio3d/read.ts';

test('Unreal worker outputs reproducible private project sources with matching art and no implicit build',async t=>{
    const dir=await mkdtemp(join(tmpdir(),'harbor-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const request=join(dir,'request.json'),out=join(dir,'out');
    const run=async fields=>{
        await writeFile(request,JSON.stringify({version:1,task:'unreal',...fields}));
        return runStudio3d(request,out);
    };
    for(const invalid of [{engine:'anything'},{triangleBudget:24001},{script:'test'},{source:'../input.glb'}])
        await assert.rejects(run(invalid));
    const rig=fitRig(1.814,[fitRig(1.814).clips.at(-1)!]);
    await writeFile(join(dir,'keeper.glb'),encodeScene({parts:prepare(keeper(),false,1.814),rig}));
    const {report,files}=await run({character:'keeper.glb'});
    assert.equal(report.nativeValidation,'pending');
    assert.equal(report.retargeted,1);
    const zip=await readFile(join(out,'unreal.zip'));
    assert.equal(hash(zip),files.find(e=>e.path==='unreal.zip')!.sha256);
    const project=verifyUnrealZip(zip);
    const art=project.get('SourceArt/asset.glb')!,actor=project.get('SourceArt/character.glb')!;
    assert.ok(art.equals(await readFile(join(out,'asset.glb'))));
    assert.ok(actor.equals(await readFile(join(out,'character.glb'))));
    assert.equal(readScene(actor).clips.at(-1)?.name,'Retarget1');
    assert.ok(unrealZip(art,actor).equals(zip));
    assert.throws(()=>unrealZip(actor,art));
    const manifest=JSON.parse(project.get('Yed1zStudio.json')!.toString());
    assert.equal(manifest.status,'source-generated');
    assert.equal(manifest.files.length,project.size-1);
    assert.ok(project.has(manifest.project));
    for(const f of manifest.files){
        const body=project.get(f.path)!;
        assert.equal(body.length,f.bytes);assert.equal(hash(body),f.sha256);
        assert.doesNotMatch(f.path,/\.(?:dll|exe|so|bat|cmd|sh|py|ps1|uasset)$/i);
    }
    const entries=Array.from(project,([archivePath,bytes])=>({archivePath,bytes}));
    for(const name of ['extra.txt','../file','sourceart/ASSET.glb','NUL','C:/file',entries[0].archivePath])
        assert.throws(()=>verifyUnrealZip(Buffer.concat(zipEntries([...entries,{archivePath:name,bytes:Buffer.of(1)}]).chunks)));
    const cpp=entries.find(e=>e.archivePath.endsWith('.cpp'))!;
    cpp.bytes=Buffer.from('changed');
    assert.throws(()=>verifyUnrealZip(Buffer.concat(zipEntries(entries).chunks)));
    for(const invalid of [Buffer.concat([zip,Buffer.of(1)]),zip.subarray(0,-1),zip.subarray(0,7),Buffer.alloc(16*1024**2+1)])
        assert.throws(()=>verifyUnrealZip(invalid));
    const directory=Buffer.from(zip);directory[directory.length-23]^=1;
    assert.throws(()=>verifyUnrealZip(directory));
});

test('Unreal recipe describes the authorized source route without granting a workspace capability',()=>{
    assert.equal(readStudioManifest({recipe:'unreal'}).operation,'scene.unreal');
    assert.throws(()=>studioWrite({recipe:'unreal',directory:'.',file:'Yed1zHarbor.uproject'}));
    for(const goal of ['Genera un progetto Unreal Engine 5','Create a UE5 project','Esporta un progetto Unreal','Crea un gioco Unreal Engine 5.8'])
        assert.equal(requestedMediaOutput(goal),'scene.unreal');
    for(const goal of ['Cos’è UE5?','Edit my Unreal project','Build an Unreal game','Create a UE5 project in the workspace','Crea un logo per Unreal'])
        assert.notEqual(requestedMediaOutput(goal),'scene.unreal');
    const models=['mesh.prepare','character.animate','scene.unreal'].map((type,i)=>({
        modelId:'studio-'+['asset','character','unreal'][i],types:[type]}));
    for(const id of ['unreal','unreal-art']){
        const recipe=productions.find(r=>r.id===id)!;
        const steps=blueprint(recipe,models,{prompt:'Harbor',review:true,width:512,height:320,foreground:'none',opacity:0,
            camera:'locked',frames:96,startFrame:0,master:false,autoDepth:false});
        const plan=readSteps(steps,models.map(m=>({...m,id:m.modelId})),()=>assert.fail(),()=>0);
        assert.equal(plan.at(-1)?.type,'scene.unreal');
        assert.equal(plan.length,id==='unreal'?3:1);
        assert.equal(steps.filter(s=>s.review).length,plan.length-1);
    }
});

test('source receipts cannot stand in for Unreal builds, foreign jobs or other game engines',()=>{
    const run={goal:'Create a UE5 project',id:'r',conversationId:'c',spec:{mediaRequest:'scene.unreal'}};
    const outputs=['unreal.zip','asset.glb','character.glb'].map((name,i)=>({name,mime:i?'model/gltf-binary':'application/zip',
        bytes:112,sha256:hash(name)}));
    const job={runId:'r',conversationId:'c',type:'scene.unreal',model:{id:'studio-unreal'},status:'succeeded',
        metrics:{triangles:321,bones:21,animations:4},outputs};
    assert.ok(verifiedMedia(run,job));
    for(const goal of ['Compila un progetto UE5','Create an Unreal executable','Unreal playtest','Create FBX','UE5 build'])
        assert.equal(verifiedMedia({...run,goal},job),false);
    for(const patch of [{type:'scene.game'},{outputs:outputs.slice(0,1)},{conversationId:'other'},{model:{id:'studio-game'}},{metrics:{bones:20}}])
        assert.equal(verifiedMedia(run,{...job,...patch}),false);
});
