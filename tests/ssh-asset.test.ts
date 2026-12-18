import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { sshAssetHost } from './ssh-asset-fixture.ts';
import path from 'node:path';
import type { ExecutionRequest } from '../src/execution/types.ts';
import { executeRemote } from '../src/execution/remote.ts';
import { executeTool } from '../src/execution/index.ts';
import { supportsAssetExport } from '../src/execution/asset-transfer.ts';
import { describeFile } from '../src/media/files.ts';
import { sha256 } from '../src/execution/workspace.ts';

const jobId='media_'+'e'.repeat(64),destination='games/assets/sky.mp4';
const manifest=JSON.stringify({jobId,prompt:'Private prompt',path:destination});
const bytes=Buffer.alloc(2_100_000,0x45);
bytes.write('ftyp',4);
const file=describeFile('video.mp4',bytes,false);
type Request=Omit<ExecutionRequest,'operation'>;

async function fixture(t:test.TestContext) {
    const {root,log,target}=await sshAssetHost(t);
    const request:Request={target,operationId:'ssh-asset',workspace:'.',signal:AbortSignal.timeout(30_000),
        assertWritable:async()=>{},approve:async()=>true};
    let reads=0;
    const run=(id:string,overrides:Partial<Request>={},name=destination,record=file)=>executeTool({
        name:'export_asset',arguments:{jobId,path:name,writeManifest:true}
    },{...request,operationId:id,...overrides},false,true,false,true,false,[],()=>({
        operation:{kind:'export-asset',path:name,jobId,file:record,manifest},
        read:async()=>{reads++;return bytes;}
    }));
    const receipt=async(operationId:string)=>(await executeRemote({...request,operation:{kind:'receipt',operationId}})).data as {state:string};
    return {root,log,request,target,run,receipt,reads:()=>reads};
}

test('SSH negotiates asset export on existing calls, transfers only approved chunks and journals verified paths',async t=>{
    const f=await fixture(t);
    assert.equal(supportsAssetExport(f.target),false);
    await executeRemote({...f.request,operation:{kind:'attest-workspace'}});
    assert.equal(supportsAssetExport(f.target),true);
    f.target.runnerGeneration=2;
    assert.equal(supportsAssetExport(f.target),false);
    f.target.runnerGeneration=1;
    const denied=await f.run('denied',{approve:async a=>{
        assert.equal(a.kind,'write');
        assert.equal(a.targetId,f.target.id);
        assert.equal(a.workspace,'.');
        assert.equal(a.digest,sha256(a.detail));
        assert.ok(a.detail.includes(file.sha256)&&a.detail.includes(manifest));
        return false;
    }});
    assert.equal(denied.denied,true);
    assert.equal(f.reads(),0);
    let revoked=false;
    const withdrawn=await f.run('revoke',{approve:async()=>{revoked=true;return true;},assertWritable:async()=>{
        if(revoked)throw new Error('Authorization changed.');
    }});
    assert.equal(withdrawn.ok,false);
    assert.match(withdrawn.output,/Nessun file salvato/);
    assert.equal((await f.receipt('revoke')).state,'failed');
    assert.equal(f.reads(),0);
    assert.doesNotMatch(await readFile(f.log,'utf8'),/asset-chunk/);
    assert.equal((await f.receipt('denied')).state,'denied');
    const success=await f.run('ok');
    assert.equal(success.ok,true);
    assert.equal(success.evidence[0].kind,'export-asset');
    assert.deepEqual(success.changedFiles,[destination,destination+'.manifest.json']);
    assert.deepEqual(await readFile(path.join(f.root,destination)),bytes);
    assert.equal(await readFile(path.join(f.root,destination+'.manifest.json'),'utf8'),manifest);
    const frames=(await readFile(f.log,'utf8')).split('\n').filter(line=>line.startsWith('asset-chunk'));
    assert.ok(frames.length>10 && frames.every(line=>Number(line.split(' ')[1])<270_000));
    const receipt=await f.receipt('ok');
    assert.equal(receipt.state,'succeeded');
    assert.doesNotMatch(JSON.stringify(receipt),/Private prompt|base64/);
    assert.equal((await f.run('collision')).ok,false);
    assert.equal((await f.receipt('collision')).state,'failed');
    assert.equal(f.reads(),1);
    assert.deepEqual(await readFile(path.join(f.root,destination)),bytes);
});

test('SSH rejects old nodes, untrusted or oversize receipts, protected paths, symlinks, altered bytes and changed destinations',async t=>{
    const f=await fixture(t);
    await writeFile(f.log+'.legacy','');
    await assert.rejects(f.run('old'),/capabilities/);
    assert.equal(supportsAssetExport(f.target),false);
    assert.doesNotMatch(await readFile(f.log,'utf8'),/start|asset-/);
    await rm(f.log+'.legacy');
    await assert.rejects(f.run('oversize',{},destination,{...file,bytes:64*1024**2+1}),{code:'MEDIA_OUTPUT'});
    await assert.rejects(f.run('escape',{},'../sky.mp4'));
    await assert.rejects(f.run('journal',{},'journal/sky.mp4'),{code:'RUNNER_STATE_PROTECTED'});
    await assert.rejects(f.run('wrong-root',{target:{...f.target,workspaceRoot:f.root+'-changed'}}),{code:'WORKSPACE_SCOPE'});
    await symlink(f.root,path.join(f.root,'alias'),'dir');
    assert.equal((await f.run('symlink',{},'alias/sky.mp4')).ok,false);
    assert.equal(f.reads(),0);
    await writeFile(f.log+'.corrupt','');
    const corrupt=await f.run('corrupt');
    assert.equal(corrupt.ok,false);
    assert.match(corrupt.output,/ricevuta originale/);
    assert.equal((await f.receipt('corrupt')).state,'failed');
    assert.deepEqual(await readdir(f.root),['alias','journal']);
    await rm(f.log+'.corrupt');
    const raced=await f.run('race',{approve:async()=>{
        await mkdir(path.join(f.root,'games/assets'),{recursive:true});
        await writeFile(path.join(f.root,destination),'keep');
        return true;
    }});
    assert.equal(raced.ok,false);
    assert.equal(await readFile(path.join(f.root,destination),'utf8'),'keep');
    assert.equal((await f.run('after',{},'games/assets/new.mp4')).ok,true);
});
