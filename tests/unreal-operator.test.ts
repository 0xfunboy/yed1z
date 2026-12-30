import {test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, readdir, rm, readFile, symlink, link, utimes} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {commands, parse, map, sequence, preset, tests} from '../ops/studio-unreal/plan.ts';
import {operate} from '../ops/studio-unreal/main.ts';
import {sandbox,verifyLimits} from '../ops/studio-unreal/linux.ts';
import {checkImport, checkPlaytest, checkTests, digest, packageProof, proof, verifyImport} from '../ops/studio-unreal/evidence.ts';
import {frameProof,pixels} from '../ops/studio-unreal/render.ts';
import {png} from '../ops/studioshot/archive.ts';
import {gauge,keeper,prepare} from '../ops/studio3d/model.ts';
import {encodeScene} from '../ops/studio3d/write.ts';
import {fitRig} from '../ops/studio3d/rig.ts';

async function temporary(t:TestContext) {
    const dir=await mkdtemp(join(tmpdir(),'unreal-operator-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    return (...args:string[])=>join(dir,...args);
}

const json=(value:unknown)=>Buffer.from(JSON.stringify(value));

test('planning is inert and GPU access requires distinct activation',async()=>{
    assert.throws(()=>parse([]));
    const plan=await operate(['--plan']);
    assert.equal(plan.status,'planned');
    assert.equal('executed' in plan && plan.executed,false);
    for(const args of [['--plan','--engine','somewhere'],['--check','--engine','a','--engine','b'],
        ['--run','--archive','source','--output','dir','--engine','somewhere'],
        ['--extract','--archive','source','--output','dir','--approve','x'.repeat(64)],
        ['--run','--tool','custom'], ['--plan','--exec','custom']]) assert.throws(()=>parse(args));
    assert.deepEqual(commands(false).map(step=>step.stage),['compile','import','automation','package','playtest']);
    const host={engine:'/opt/UE_5.8',devices:['/dev/dri/renderD128'],version:'5.8.0',versionSha256:'0'.repeat(64)};
    for(const step of commands(true)) {
        const flags=sandbox(host,'/private/slot',step);
        assert.ok(flags.includes('--unshare-all') && flags.includes('--clearenv') && !flags.includes('--share-net'));
        assert.equal(flags.includes('--dev-bind'),step.stage==='render');
        assert.equal(flags.includes('-RenderOffscreen'),step.stage==='render');
        assert.equal(flags.includes('-run=Yed1zImport'),step.stage==='import');
        assert.ok(!flags.includes(process.cwd()) && !flags.includes('/home'));
    }
});

test('missing and user-controlled installations cannot launch commands',async t=>{
    const f=await temporary(t);
    await assert.rejects(operate(['--check','--engine',f('absent')]));
    await mkdir(f('Engine','Binaries','Linux'),{recursive:true});
    await writeFile(f('Engine','Binaries','Linux','UnrealEditor'),'#!/bin/sh\nexit 99\n',{mode:0o700});
    await assert.rejects(operate(['--check','--engine',f()]));
    await writeFile(f('bad.zip'),'invalid');
    const before=await readdir(f());
    await assert.rejects(operate(['--run','--archive',f('bad.zip'),'--approve','0'.repeat(64),'--output',f('stage'),'--engine',f()]),/digest/);
    assert.deepEqual(await readdir(f()),before);
});

test('verified archive is staged from regenerated entries only, never merged or executed',async t=>{
    const {unrealZip,unrealFiles}=await import('../ops/studio3d/unreal/index.ts');
    const f=await temporary(t);
    const asset=encodeScene({parts:prepare(gauge(),false)}), actor=encodeScene({parts:prepare(keeper(),false,1.814),rig:fitRig(1.814)});
    const bytes=unrealZip(asset,actor);
    const zip=f('Harbor.zip'),output=f('stage');
    await writeFile(zip,bytes);
    assert.equal((await operate(['--plan','--archive',zip])).status,'source-verified');
    assert.deepEqual(await readdir(f()),['Harbor.zip']);
    const args=(sha:string)=>['--extract','--archive',zip,'--approve',sha,'--output',output];
    await assert.rejects(operate(args('0'.repeat(64))),/digest/);
    const tampered=Buffer.from(bytes);
    const index=tampered.indexOf('using UnrealBuildTool');
    assert.ok(index>0);
    tampered[index]=0;
    await writeFile(zip,tampered);
    await assert.rejects(operate(args(digest(tampered))),/Invalid/);
    assert.deepEqual(await readdir(f()),['Harbor.zip']);
    await writeFile(zip,bytes);
    const sha=digest(bytes);
    await assert.rejects(operate(['--run','--engine',f(),...args(sha).slice(1)]));
    assert.deepEqual(await readdir(f()),['Harbor.zip']);
    assert.equal((await operate(args(sha))).status,'source-staged');
    for (const [file,expected] of unrealFiles(asset,actor)) assert.deepEqual(await readFile(f('stage',file)),expected);
    await assert.rejects(operate(args(sha)),/already exists/);
});

test('file aliases are rejected before parsing',{skip:process.platform==='win32'},async t=>{
    const f=await temporary(t);
    await writeFile(f('src'),'not an archive');
    await symlink(f('src'),f('alias'));
    await assert.rejects(operate(['--plan','--archive',f('alias')]),/alias/);
    await link(f('src'),f('hardlink'));
    await assert.rejects(operate(['--plan','--archive',f('src')]),/Unsafe/);
});

function fixture(){
    const asset=Buffer.from('mesh'), actor=Buffer.from('rig');
    const files=new Map([['SourceArt/asset.glb',asset],['SourceArt/character.glb',actor]]);
    const sha1=(b:Buffer)=>createHash('sha1').update(b).digest('hex');
    files.set('Yed1zStudio.json',json({art:{character:{animations:['Idle','Walk','Turn','Reach']}}}));
    const record={version:1,success:true,map,sequence,moviePreset:preset,engine:'5.8.1-100',bones:21,
        packages:[sequence,preset,'/Game/Yed1z/Blueprints/BP_Harbor','/Game/Yed1z/Generated/M_Harbor'],
        enabledPlugins:{Interchange:true,InterchangeAssets:true,MovieRenderPipeline:true},
        blueprint:'/Game/Yed1z/Blueprints/BP_Harbor',staticMeshes:1,skeletalMeshes:1,materials:1,cameraCuts:1,
        fps:30,frames:90,assetSha1:sha1(asset),characterSha1:sha1(actor),animations:['Idle','Walk','Turn','Reach']};
    return {files,record,actor,sha1};
}

test('every import fingerprint and named automation result must match',()=>{
    const {files,record,actor,sha1}=fixture();
    assert.equal(checkImport(json(record),files,'5.8.1').materials,1);
    for(const bad of [{packages:[...record.packages,'/Game/Yed1z/../x']},{enabledPlugins:{}},{bones:20},{success:false},{assetSha1:sha1(actor)},{animations:['Idle']},{fps:24},{materials:0},{engine:'5.7.2'}])
        assert.throws(()=>checkImport(json({...record,...bad}),files,'5.8.1'));
    const report={failed:0,succeeded:2,succeededWithWarnings:0,inProcess:0,notRun:0,
        tests:tests.map(fullTestPath=>({fullTestPath,state:'Success',errors:0}))};
    assert.deepEqual(checkTests(json(report)).tests,tests);
    for(const bad of [{failed:1},{succeeded:3,succeededWithWarnings:-1},{inProcess:1},{tests:[report.tests[0],report.tests[0]]},{tests:[]}])
        assert.throws(()=>checkTests(json({...report,...bad})));
    const ready='YED1Z_HARBOR_READY\n';
    assert.throws(()=>checkPlaytest(ready));
    assert.ok(checkPlaytest(ready+'YED1Z_HARBOR_PLAYTEST_OK').completed);
});

test('missing packages and blank, damaged or incomplete movie frames fail closed',async t=>{
    const f=await temporary(t);
    await assert.rejects(packageProof(f()));
    const frame=Buffer.alloc(1280*720*3);
    assert.throws(()=>pixels(png(1280,720,frame)),/Empty/);
    frame.fill(123,0,5000);
    const valid=png(1280,720,frame);
    assert.equal(pixels(valid),digest(frame));
    const dir=f('Project','Saved','Yed1z','Frames');
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,'Harbor_0000.png'),valid);
    await assert.rejects(frameProof(f()),/90/);
    valid[50]^=1;
    assert.throws(()=>pixels(valid));
});

test('Windows staging accepts local drive paths and rejects UNC, device and alternate data streams',async()=>{
    const {windowsDrivePath}=await import('../ops/studio-unreal/evidence.ts');
    assert.ok(windowsDrivePath('C:\\Private Folder\\Harbor-01'));
    for (const bad of ['\\\\host\\share\\Zip','\\\\?\\C:\\folder','C:\\con','C:\\input.zip:extra','C:\\parent.\\work','D:relative'])
        assert.equal(windowsDrivePath(bad),false);
});

test('import evidence binds staged sources and saved packages and rejects stale or partial receipts',async t=>{
    const f=await temporary(t);
    const {files,record}=fixture();
    async function put(file:string,data:Buffer){
        await mkdir(dirname(f(file)),{recursive:true});
        await writeFile(f(file),data);
    }
    for(const [name,data] of files)await put(name,data);
    const header=Buffer.alloc(80);
    header.writeUInt32LE(0x9e2a83c1);
    await put('Content/Yed1z/Maps/Harbor.umap',header);
    for(const name of record.packages)await put('Content/'+name.slice('/Game/'.length)+'.uasset',header);
    const log='Saved/Yed1z/Import.json';
    const verify=(hash='a'.repeat(64))=>verifyImport(f(),files,hash,'5.8.1');
    await put(log+'.partial',json(record));
    await assert.rejects(verify(),/Incomplete/);
    await put(log,json(record));
    await assert.rejects(verify(),/Incomplete/);
    await rm(f(log+'.partial'));
    const result=await verify();
    assert.equal(result.version,2);
    assert.equal(result.characterSha256,digest(files.get('SourceArt/character.glb')!));
    assert.notEqual(result.bindingSha256,(await verify('b'.repeat(64))).bindingSha256);
    await utimes(f(log),1,1);
    await assert.rejects(verify(),/Stale/);
    await put(log,json(record));
    await put('SourceArt/asset.glb',Buffer.from('changed'));
    await assert.rejects(verify(),/approved ZIP/);
    for(const invalid of ['../other','/absolute','Content/../receipt','Content/x:stream','Content\\x'])
        await assert.rejects(proof(f(),invalid),/output path/);
});

test('operator enforces a finite cgroup and build volume before native execution',()=>{
    const GiB=1024**3;
    const valid:[string,string,string,number,number,boolean]=[String(32*GiB),'0','2048',128*GiB,64*GiB,true];
    assert.equal(verifyLimits(...valid).wallTimeMs,8*60*60*1000);
    for(const [slot,bad] of [[0,'max'],[0,String(65*GiB)],[1,'max'],[1,String(9*GiB)],[2,'4097'],
        [2,'0'],[3,257*GiB],[4,23*GiB],[5,false]] as const){
        const args=[...valid] as typeof valid;
        Object.assign(args,{[slot]:bad});
        assert.throws(()=>verifyLimits(...args),/Require/);
    }
});

test('manual import inspection requires an approved revision and refuses execution flags',async()=>{
    const args=['--verify-import','--archive','Harbor.zip','--project','Project','--engine','Engine','--approve','a'.repeat(64)];
    assert.equal(parse(args).mode,'verify-import');
    for(const bad of [args.slice(0,-2),[...args,'--render'],[...args,'--output','dir']])assert.throws(()=>parse(bad));
    await assert.rejects(operate(args,AbortSignal.abort()),{name:'AbortError'});
});
