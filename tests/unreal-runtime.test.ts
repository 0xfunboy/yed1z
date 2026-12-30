import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {runtimeFiles} from '../ops/studio3d/unreal/runtime.ts';
import {materialSource} from '../ops/studio3d/unreal/runtime-material.ts';

const runtime=runtimeFiles(),folder='Source/Yed1zHarbor/';
const cpp=(name:string)=>runtime[folder+'Private/'+name+'.cpp'];
const header=(name:string)=>runtime[folder+'Public/'+name+'.h'];

test('Harbor emits deterministic native project sources with aligned targets, UHT and packaged content',()=>{
    assert.deepEqual(runtime,runtimeFiles());
    const descriptor=JSON.parse(runtime['Yed1zHarbor.uproject']);
    assert.equal(descriptor.EngineAssociation,'5.8');
    assert.deepEqual(descriptor.TargetPlatforms,['Windows','Linux']);
    assert.deepEqual(descriptor.Modules,[{Name:'Yed1zHarbor',Type:'Runtime',LoadingPhase:'Default'}]);
    for(const plugin of ['Yed1zStudio','Interchange','InterchangeAssets','MovieRenderPipeline','GameplayAbilities',
        'Niagara','ProceduralMeshComponent'])assert.ok(descriptor.Plugins.some((p:{Name:string,Enabled:boolean})=>p.Name===plugin&&p.Enabled));
    for (const [target,type] of [['Yed1zHarbor','Game'],['Yed1zHarborEditor','Editor']]){
        const project=runtime['Source/'+target+'.Target.cs'];
        assert.ok(project.includes('class '+target+'Target : TargetRules'));
        assert.ok(project.includes('TargetType.'+type));
    }
    const deps=runtime[folder+'Yed1zHarbor.Build.cs'];
    assert.doesNotMatch(deps,/UnrealEd|MaterialEditor|InterchangeEngine|HTTP|Sockets|Networking/);
    for(const module of ['GameplayAbilities','AIModule','AssetRegistry','Niagara','ProceduralMeshComponent'])
        assert.ok(deps.includes('"'+module+'"'));
    const map='/Game/Yed1z/Maps/Harbor';
    assert.ok(runtime['Config/DefaultEngine.ini'].includes('GameDefaultMap='+map));
    assert.ok(runtime['Config/DefaultGame.ini'].includes('MapsToCook=(FilePath="'+map+'")'));
    assert.ok(runtime['Config/DefaultGame.ini'].includes('DirectoriesToAlwaysCook=(Path="/Game/Yed1z")'));
    for(const name of ['HarborDock','HarborKeeper','Yed1zHarborMode']){
        assert.ok(cpp(name).startsWith('#include "'+name+'.h"'));
        assert.equal(header(name).split('\n').filter(line=>line.startsWith('#include')).at(-1),'#include "'+name+'.generated.h"');
    }
    assert.equal(new Set(Object.keys(runtime).map(path=>path.toLowerCase())).size,Object.keys(runtime).length);
    assert.doesNotMatch(Object.values(runtime).join('\n'),/CreateProc\(|CreateRequest\(|https?:\/\/|LaunchURL\(|ConsoleCommand\(|ExecuteConsoleCommand\(/);
});

test('native content and playtest consume the same game, save and ability paths',()=>{
    const mode=cpp('Yed1zHarborMode'),keeper=cpp('HarborKeeper'),world=cpp('HarborDock');
    assert.ok(mode.includes('if (bTest || bSaveIssue) return;'));
    assert.ok(mode.includes('if (!bTest && UGameplayStatics::DoesSaveGameExist'));
    assert.ok(mode.includes('Person->Drive(AutoMove)'));
    assert.ok(mode.includes('if (bUse) Person->Use()'));
    assert.ok(keeper.includes('Abilities->TryActivateAbilityByClass'));
    assert.ok(keeper.includes('GetMesh()->PlayAnimation'));
    assert.ok(world.includes('for (const auto& B:Harbor::Blocks)'));
    assert.ok(world.includes('State.Pitch()'));
    for(const source of [mode,materialSource])assert.ok(source.includes('/Game/Yed1z/Generated/M_Harbor'));
    for(const marker of ['READY','PLAYTEST_OK','PLAYTEST_FAILED'])
        assert.equal(mode.split('YED1Z_HARBOR_'+marker).length,2);
    for(const suite of ['Rules','Assets'])
        assert.ok(cpp('Tests/HarborRuntimeTests').includes('Yed1z.Harbor.'+suite));
});

const fixture=String.raw`#include "HarborRules.h"
#include <cassert>
#include <limits>
int main()
{
    using namespace Harbor;
    for (int Hz=10; Hz<=480; ++Hz) assert(Exercise(1.0/Hz));
    assert(!Exercise(0) && !Exercise(1) && !Exercise(-1));
    assert(Clear(Start) && !Clear({1000,0}) && !Clear({0,510}));
    for (const Block& B:Blocks) assert(!Clear(B.Center));
    assert(!Clear({std::numeric_limits<double>::quiet_NaN(),0}));
    assert(std::abs(Controls(1,1).Length()-1)<1e-8);
    assert(Controls(.25,0).Length()==.25 && Controls(0,0).Length()==0);
    Quest Q;
    const XY Open{-100,0},Delivery{-49,300};
    assert(!Q.Begin(Start) && !Q.Begin(Delivery));
    assert(Q.Begin(Open) && !Q.Begin(Open));
    assert(!Q.Advance(Contact,Start) && !Q.Busy() && Q.Stage==0);
    assert(Q.Begin(Open));
    assert(!Q.Advance(.5,Open) && !Q.HasPack());
    assert(Q.Advance(.125,Open) && Q.HasPack() && Q.Busy());
    assert(Q.Pitch()<0 && Q.Pitch()>-98);
    assert(!Q.Advance(1,Open) && Q.Pitch()==-98 && !Q.Busy());
    assert(!Q.Begin(Open) && Q.Begin(Delivery));
    assert(Q.Advance(1.5,Delivery) && Q.Finished() && !Q.HasPack());
    assert(!Q.Begin(Delivery) && Q.Transitions==2);
    assert(!Q.Restore(0,1) && !Q.Restore(1,-1) && !Q.Restore(1,3));
    assert(Q.Finished() && Q.Restore(1,1) && Q.HasPack() && Q.Pitch()==-98);
    assert(Q.Restore(1,0) && Q.Pitch()==0 && Q.Transitions==0);
}
`;

test('compile and execute the generated game rules in C++20 with 471 frame rates',async t=>{
    const cc=['g++','clang++'].find(name=>spawnSync(name,['--version'],{timeout:5000}).status===0);
    if(!cc)return t.skip('Requires a local C++20 compiler');
    const cwd=await mkdtemp(join(tmpdir(),'harbor-cpp-'));
    t.after(()=>rm(cwd,{recursive:true,force:true}));
    await writeFile(join(cwd,'HarborRules.h'),header('HarborRules'));
    await writeFile(join(cwd,'fixture.cpp'),fixture);
    const executable=join(cwd,process.platform==='win32'?'fixture.exe':'fixture');
    const opts={cwd,timeout:30000,encoding:'utf8'} as const;
    const compile=spawnSync(cc,['-Wall','-Wextra','-Werror','-pedantic-errors','-std=c++20','fixture.cpp','-o',executable],opts);
    assert.equal(compile.status,0,compile.stderr||compile.error?.message);
    const check=spawnSync(executable,[],opts);
    assert.equal(check.status,0,check.stderr||check.error?.message);
});
