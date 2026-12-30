import assert from 'node:assert/strict';
import test from 'node:test';
import {commands,map,preset,sequence} from '../ops/studio-unreal/plan.ts';
import {gauge,keeper,prepare} from '../ops/studio3d/model.ts';
import {fitRig} from '../ops/studio3d/rig.ts';
import {encodeScene} from '../ops/studio3d/write.ts';
import {editorFiles} from '../ops/studio3d/unreal/editor.ts';
import {runtimeFiles} from '../ops/studio3d/unreal/runtime.ts';

const files=editorFiles();
const root='Plugins/Yed1zStudio/';
const modulePath=root+'Source/Yed1zStudio/';
const cpp=files[modulePath+'Private/Yed1zImportCommandlet.cpp'];

test('Harbor includes a project-local Editor module, without a runtime dependency on editor tools',()=>{
    assert.deepEqual(files,editorFiles());
    assert.equal(Object.keys(files).length,5);
    for(const [key,body] of Object.entries(files)){
        assert.ok(key.startsWith(root)&&!key.includes('..'));
        assert.doesNotMatch(body,/https?:|FPlatformProcess|IHttpRequest|RunPython|FParse::|FCommandLine|FPaths::LaunchDir/);
    }
    const project=runtimeFiles();
    const enabled=JSON.parse(project['Yed1zHarbor.uproject']).Plugins;
    const plugin=JSON.parse(files[root+'Yed1zStudio.uplugin']);
    assert.deepEqual(plugin.Modules,[{Name:'Yed1zStudio',Type:'Editor',LoadingPhase:'Default'}]);
    for(const item of [...plugin.Plugins,{Name:'Yed1zStudio',Enabled:true}])assert.ok(
        enabled.some((p:{Name:string,Enabled:boolean})=>p.Name===item.Name&&p.Enabled));
    assert.doesNotMatch(project['Source/Yed1zHarbor/Yed1zHarbor.Build.cs'],/Yed1zStudio|UnrealEd/);
    assert.match(files[modulePath+'Private/Yed1zStudio.cpp'],/UYed1zImportCommandlet::ImportProject\(\)/);
    assert.match(cpp,/Main\(const FString&\)[^}]*return ImportProject\(\) \? 0 : 1;/);
});

test('Generated GLBs fit the editor input contract including each retargeted clip',()=>{
    const rig=fitRig(1.814,fitRig(1.814).clips.slice(0,2));
    const prop=encodeScene({parts:prepare(gauge(),true)});
    const actor=encodeScene({parts:prepare(keeper(),false,1.814),rig});
    assert.ok(prop.length+actor.length<=8*1024**2);
    const [a,b]=[prop,actor].map(data=>{
        assert.equal(data.readUInt32LE(0),0x46546c67);
        const length=data.readUInt32LE(12);
        assert.equal(data.readUInt32LE(20+length),data.length-28-length);
        const text=data.toString('utf8',20,20+length);
        assert.doesNotMatch(text,/"(?:uri|extensions)"\s*:/i);
        const parsed=JSON.parse(text);
        assert.deepEqual(parsed.asset,{version:'2.0',generator:'YED1Z Studio 3D'});
        for(const mat of parsed.materials)assert.ok(mat.pbrMetallicRoughness);
        for(const image of parsed.images??[])assert.equal(image.mimeType,'image/png');
        return parsed;
    });
    assert.ok(a.meshes.length>1&&!a.skins&&!a.animations);
    assert.ok(b.skins.length===1&&b.skins[0].joints.length>=21);
    for(const name of ['Hips','Head','RightHand','LeftHand','RightFoot','LeftFoot'])
        assert.ok(b.skins[0].joints.some((i:number)=>b.nodes[i].name===name)&&cpp.includes('TEXT("'+name+'")'));
    assert.deepEqual(b.animations.map((c:{name:string})=>c.name),['Idle','Walk','Turn','Reach','Retarget1','Retarget2']);
    for(const check of ['EmbeddedOnly','bBakeMeshes = true','EInterchangeCombineStaticMeshesBehavior::All',
        'Clips.Num() != Art.Clips.Num()','Match->GetSkeleton() != Skeleton','Match->GetPlayLength() > 0',
        'Options.bReplaceExisting = false','FILEWRITE_NoReplaceExisting'])assert.ok(cpp.includes(check),check);
});

test('Import evidence is emitted after both saves and source recheck, with paths matching Linux render plan',()=>{
    const body=cpp.slice(cpp.indexOf('bool UYed1zImportCommandlet::ImportProject'));
    const steps=['CleanDestination','InspectSource(false','InspectSource(true','ImportArt(Prop','ImportArt(Actor',
        'CreateReview','SavePackages','CurrentActor.Fingerprint != Actor.Fingerprint','SaveEvidence'];
    let cursor=-1;
    for(const step of steps){
        const index=body.indexOf(step);
        assert.ok(index>cursor,step);
        cursor=index;
    }
    const plan=commands(true);
    assert.ok(plan.find(s=>s.stage==='import')?.argv.includes('-run=Yed1zImport'));
    const render=plan.find(s=>s.stage==='render')!.argv;
    for(const path of [map,preset,sequence]){
        assert.ok(render.some(arg=>arg.includes(path)));
        assert.ok(cpp.includes('TEXT("'+path+'")'));
    }
    for(const field of ['assetSha1','characterSha1','staticMeshes','skeletalMeshes','animations','textures',
        'materials','packages','bones','enabledPlugins','moviePreset','map','sequence','blueprint'])
        assert.ok(cpp.includes('Field(TEXT("'+field+'")'),field);
    for(const value of ['FrameRate = 30','Frames = 90','FIntPoint(1280, 720)','Harbor_{frame_number}',
        'Shot->GetCameraBindingID().GetGuid() != Guid','(Frames - 1) * UnitsPerFrame','CompileBlueprint(BP)'])
        assert.ok(cpp.includes(value),value);
});
