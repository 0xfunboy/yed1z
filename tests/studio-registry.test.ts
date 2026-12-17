import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {archiveProject,restoreProject} from '../src/studio/archive.ts';
import {studioSession,studioWrite,readStudioManifest} from '../src/studio/gateway.ts';
import {blueprint} from '../src/studio/recipes.ts';
import {capacity} from '../src/studio/capacity.ts';
import type {Telemetry} from '../src/contracts.ts';

test('Studio MCP requires negotiation, rejects arbitrary tools and never accepts a path as a recipe',()=>{
    const handle=studioSession();
    const send=(method:string,params={})=>handle({jsonrpc:'2.0',id:1,method,params});
    assert.ok('error' in send('tools/list')!);
    send('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'test',version:'1'}});
    assert.ok('error' in send('tools/list')!);
    handle({jsonrpc:'2.0',method:'notifications/initialized'});
    assert.match(JSON.stringify(send('tools/list')),/studio_manifest/);
    assert.ok('error' in send('tools/call',{name:'studio_file'})!);
    assert.ok('error' in send('tools/call',{name:'studio_manifest',arguments:{recipe:'../game'}})!);
    assert.deepEqual(readStudioManifest({recipe:'godot'}),blueprint('godot').manifest);
    for(const directory of ['','..','/root','C:/','a/../b','a\\b'])
        assert.throws(()=>studioWrite({recipe:'godot',directory,file:'project.godot'}));
    assert.throws(()=>studioWrite({recipe:'godot',directory:'.',file:'constructor'}));
});

test('Studio capacity excludes stale measurements and keeps dedicated and unified budgets separate',()=>{
    const t:Telemetry={nodeId:'test',quality:'measured',status:'online',observedAt:new Date().toISOString(),
        diskTotalBytes:200*2**30,diskUsedBytes:10*2**30,ramTotalBytes:122*2**30,ramUsedBytes:22*2**30,
        gpuMemoryTotalBytes:24*2**30,gpuMemoryUsedBytes:21.5*2**30};
    assert.equal(capacity(t,'dedicated',20000),'memory');
    assert.equal(capacity(t,'unified',20000),'within-budget');
    assert.equal(capacity({...t,metricObservedAt:{ramUsedBytes:'invalid'}},'unified',20000),'unmeasured');
    assert.equal(capacity({...t,diskUsedBytes:t.diskTotalBytes},'unified',20000),'disk');
    assert.equal(capacity({...t,status:'stale'},'dedicated',20000),'unmeasured');
});

test('Studio project archive restores all source bytes and rejects a changed object without leaving partial files',async t=>{
    const dir=await mkdtemp(join(tmpdir(),'studio-archive-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const {files,manifest}=blueprint('godot');
    for(const [name,bytes] of Object.entries(files))await writeFile(join(dir,name),bytes);
    const store=join(dir,'store'), out=join(dir,'out');
    const rev=await archiveProject(dir,store,'studio.json');
    assert.equal(await archiveProject(dir,store,'studio.json'),rev);
    await restoreProject(store,rev,out);
    await assert.rejects(restoreProject(store,rev,out));
    for(const [name,bytes] of Object.entries(files))assert.equal(await readFile(join(out,name),'utf8'),bytes);
    await writeFile(join(store,manifest.assets.at(-1)!.sha256),'changed');
    await assert.rejects(restoreProject(store,rev,out+'2'));
    await assert.rejects(readFile(join(out+'2',manifest.assets[0].path)));
});
