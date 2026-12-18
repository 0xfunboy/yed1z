import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, link, symlink, writeFile, readFile, rm, truncate } from 'node:fs/promises';
import { renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execute, executeTool, toolDefinitions, type ExecutionRequest, type ExecutionTarget } from '../src/execution/index.ts';
import { inheritFileReservations } from '../src/execution/runner-capabilities.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

const offered=(target:ExecutionTarget)=>toolDefinitions(target,true,true).some(t=>t.name==='inspect_file');
const inspect=(request:Omit<ExecutionRequest,'operation'>,file:string,expected?:string)=>
    executeTool({name:'inspect_file',arguments:JSON.stringify({path:file,sha256:expected})},request,true,true);
const access=(target:ExecutionTarget)=>({
    target, workspace:'project', signal:AbortSignal.timeout(20_000),
    approve:async()=>assert.fail('read required approval'),
    assertWritable:async()=>assert.fail('read required write access')
});

async function local(t:test.TestContext) {
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-inspect-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const target:ExecutionTarget={id:'local',nodeId:'node',kind:'local',workspaceRoot:root,
        commands:[],runnerStateDirectory:path.join(root,'project','private')};
    const folder=path.join(root,'project');
    await mkdir(folder);
    return {folder,target,request:access(target)};
}

test('inspect_file hashes text, empty files and streamed binary chunks with no file contents in receipts',async t=>{
    const {folder,target,request}=await local(t);
    assert.ok(offered(target));
    const editor={...target,kind:'editor' as const,editorExecute:async()=>assert.fail('editor dispatch')};
    assert.ok(!offered(editor));
    await assert.rejects(execute({...request,target:editor,operation:{kind:'hash-file',path:'x'}}),/registered workspace/);
    const file='pesi.bin';
    for (const payload of [Buffer.alloc(0),Buffer.from('testo con accenti è'),Buffer.alloc(2*1024**2+19,0xff)]) {
        await writeFile(path.join(folder,file),payload);
        const digest=sha256(payload),data={path:file,bytes:payload.length,sha256:digest};
        const result=await inspect(request,file);
        assert.equal(result.ok,true);
        assert.deepEqual(result.data,data);
        assert.equal(result.output,JSON.stringify(data));
        assert.equal(result.evidence[0]?.outputSha256,sha256(result.output));
        assert.equal(result.evidence[0]?.kind,'hash-file');
        assert.equal(result.changedFiles,undefined);
        const verified=await inspect(request,file,digest.toUpperCase());
        assert.deepEqual(verified.data,{...data,matches:true});
        assert.equal(verified.ok,true);
        const mismatch=await inspect(request,file,'0'.repeat(64));
        assert.deepEqual(JSON.parse(mismatch.output),{...data,matches:false});
        assert.equal(mismatch.ok,false);
    }
    await assert.rejects(inspect(request,file,'bad'),{code:'ACTION_ARGUMENTS_INVALID'});
    await assert.rejects(execute({...request,operation:{kind:'hash-file',path:file,sha256:''}}),/64 hexadecimal/);
});

test('file hashing preserves protected paths, runner state, link, size, grant and identity boundaries',async t=>{
    const {folder,request}=await local(t);
    const file=path.join(folder,'file');
    await writeFile(file,'foo');
    await mkdir(path.join(folder,'private'));
    await writeFile(path.join(folder,'private','state'),'do not hash');
    await symlink(file,path.join(folder,'symbolic'));
    await symlink(folder,path.join(folder,'alias'));
    for (const p of ['../file','.env','.ssh/config','.config/credentials','private/state','.','symbolic','alias/file'])
        await assert.rejects(inspect(request,p),/workspace|journal|regular file|Symlinks/);
    await link(file,path.join(folder,'alias.bin'));
    await assert.rejects(inspect(request,'file'),/Hard links/);
    await rm(path.join(folder,'alias.bin'));
    await truncate(file,256*1024**3+1);
    await assert.rejects(inspect(request,'file'),/256 GiB/);
    await writeFile(file,'original');
    await writeFile(file+'.new','replaced');
    let valid=true;
    await assert.rejects(inspect({...request,onEvent:()=>{valid=false;},assertReadable:()=>assert.ok(valid,'grant revoked')},'file'),/grant revoked/);
    await assert.rejects(inspect({...request,onEvent:()=>renameSync(file+'.new',file)},'file'),/changed/);
});

test('file inspection accepts an 81 GiB sparse shard, reports size without allocating it and stops immediately on abort',async t=>{
    const {folder,request}=await local(t);
    const file=path.join(folder,'model.gguf');
    await writeFile(file,'');
    await truncate(file,81*1024**3);
    const abort=new AbortController(),events:string[]=[];
    await assert.rejects(inspect({...request,signal:abort.signal,onEvent:event=>{
        events.push(event.message); abort.abort(new Error('cancelled'));
    }},'model.gguf'),/cancelled/);
    assert.deepEqual(events,[`SHA-256 · 0 / ${81*1024**3} byte`]);
});

test('real SSH runner hashes after negotiation, refuses unconfirmed hosts and validates metadata before release',async t=>{
    const {target,root,log}=await sshAssetHost(t);
    const request=access(target);
    const payload=Buffer.from([0x00,0x01,0x02,0xff]);
    await mkdir(path.join(root,'project'));
    await writeFile(path.join(root,'project','model.bin'),payload);
    assert.equal(offered(target),false);
    await assert.rejects(inspect(request,'model.bin'),/unavailable/);
    await execute({...request,operation:{kind:'attest-workspace'}});
    assert.ok(offered(target));
    const probed={...target};
    inheritFileReservations(target,probed);
    assert.ok(offered(probed));
    probed.sshHost='elsewhere';
    assert.ok(!offered(probed));

    const events:string[]=[];
    const result=await inspect({...request,onEvent:e=>events.push(e.message)},'model.bin',sha256(payload));
    assert.deepEqual(events,['SHA-256 · 0 / 4 byte','SHA-256 · 4 / 4 byte']);
    assert.equal(result.ok,true);
    assert.deepEqual(result.data,{path:'model.bin',bytes:4,sha256:sha256(payload),matches:true});
    const mismatch=await inspect(request,'model.bin','f'.repeat(64));
    assert.equal(mismatch.ok,false);
    assert.deepEqual(JSON.parse(mismatch.output),{path:'model.bin',bytes:4,sha256:sha256(payload),matches:false});
    await assert.rejects(execute({...request,operation:{kind:'hash-file',path:'.env'}}),/protected/);
    let checks=0;
    await assert.rejects(inspect({...request,assertReadable:async()=>{
        if (++checks>1) throw new Error('SSH grant revoked');
    }},'model.bin'),/SSH grant revoked/);
    await writeFile(log+'.badHash','');
    await assert.rejects(inspect(request,'model.bin'),/Invalid remote file inspection receipt/);
    await writeFile(log+'.legacyHash','');
    const before=(await readFile(log,'utf8')).length;
    await assert.rejects(inspect(request,'model.bin'),/capabilities/);
    assert.match((await readFile(log,'utf8')).slice(before),/^hello [0-9]+\n$/);
    assert.equal(offered(target),false);
    await assert.rejects(inspect(request,'model.bin'),/unavailable/);
});
