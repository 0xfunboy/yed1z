import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { EditorJob, EditorJobResult, EditorMount } from '../src/editor-workspace-protocol.ts';
import { executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import { editorNativeShell } from '../src/execution/editor-native-command.ts';
import { sha256 } from '../src/execution/workspace.ts';

async function fixture(t:test.TestContext) {
    const root = await realpath(await mkdtemp(path.join(tmpdir(),'yed1z-guard-')));
    t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
    const protectedDir = path.join(root,'data','archive');
    await mkdir(protectedDir,{recursive:true});
    const marker = path.join(protectedDir,'important.txt');
    await writeFile(marker,'original');
    const nativeShell = await editorNativeShell();
    assert.ok(nativeShell);
    const mount:EditorMount = {...await selectedDirectory(root),platform:process.platform as EditorMount['platform'],
        host:'pc',device:'a'.repeat(64),keyDigest:'b'.repeat(64),nativeShell};
    const policy = {enableFolderGuard:false,protectedFolders:[protectedDir],requireIsolatedCommands:false};
    let confirmations = 0;
    const execute = (operation:EditorJob['operation'],approvalDigest?:string) => executeEditorJob(mount,'project',{
        id:'job',operationId:(operation.kind==='trash-workbench-entry'?'trash_':'op_')+'a'.repeat(32),
        operation,approvalDigest,expiresAt:Date.now()+15000,
        ...(approvalDigest ? {automaticTurn:{id:'b'.repeat(32),runId:'run_'+'a'.repeat(32),conversationId:'chat'}} : {})
    },AbortSignal.timeout(12000),async()=>{confirmations++},()=>policy);
    return {root,marker,policy,execute,nativeShell,confirmations:()=>confirmations};
}

function denied(value:EditorJobResult) {
    assert.ok('result' in value && value.result.denied && !value.result.ok,JSON.stringify(value));
    assert.match(value.result.output,/Protezione del PC/);
    assert.deepEqual(value.result.evidence,[]);
    assert.equal(value.approval,undefined);
}

test('PC guard protects nested Git working directories before consent',async t=>{
    const f=await fixture(t);
    denied(await f.execute({kind:'process',executable:'git',args:['-C','data','-C','archive','status','--short']}));
    assert.equal(f.confirmations(),0);
});

test('PC guard is optional for build scripts with variable output paths and still requires an approved command',async t=>{
    const f=await fixture(t);
    f.policy.protectedFolders=[];
    const args=process.platform==='win32'
        ? ['-NoProfile','-NonInteractive','-Command',"$out='build-report.txt'; Set-Content -Path $out -Value ready -Encoding ASCII"]
        : ['-c','out=build-report.txt; echo ready > "$out"'];
    const command={kind:'process' as const,executable:f.nativeShell,args};
    const output=path.join(f.root,'build-report.txt');
    const prepared=await f.execute(command);
    assert.ok('approval' in prepared && prepared.approval,JSON.stringify(prepared));
    f.policy.enableFolderGuard=true;
    denied(await f.execute(command,prepared.approval.digest));
    assert.equal(f.confirmations(),0);
    await assert.rejects(stat(output),{code:'ENOENT'});
    f.policy.enableFolderGuard=false;
    const completed=await f.execute(command,prepared.approval.digest);
    assert.ok('result' in completed && completed.result.ok,JSON.stringify(completed));
    assert.equal(f.confirmations(),1);
    assert.equal((await readFile(output,'utf8')).trim(),'ready');
    denied(await f.execute({kind:'write',path:'.ssh/config',content:'private'}));
});

test('PC guard denies writing or trashing protected data and parents while allowing sibling writes and reads',async t=>{
    const f=await fixture(t);
    const file='data/archive/important.txt';
    const initial=await f.execute({kind:'read',path:file});
    assert.ok('result' in initial && initial.result.ok && initial.result.output.includes('original'));
    denied(await f.execute({kind:'write',path:file,content:'changed',expectedSha256:sha256('original')}));
    denied(await f.execute({kind:'create-directory',path:'data/archive/child'}));
    for (const target of [file,'data/archive','data']) {
        denied(await f.execute({kind:'trash-workbench-entry',path:target,identity:'a'.repeat(64)}));
    }
    const write = {kind:'write' as const,path:'data/elsewhere.txt',content:'confirmed'};
    const prepare=await f.execute(write);
    assert.ok('approval' in prepare && prepare.approval);
    const done=await f.execute(write,prepare.approval.digest);
    assert.ok('result' in done && done.result.ok);
    assert.equal(f.confirmations(),1);
    assert.equal(await readFile(f.marker,'utf8'),'original');
    assert.equal(await readFile(path.join(f.root,write.path),'utf8'),'confirmed');
    await assert.rejects(stat(path.join(f.root,'data','archive','child')),{code:'ENOENT'});
});

test('PC guard refuses a previously approved job when the protected folders change',async t=>{
    const f=await fixture(t);
    const operation={kind:'write' as const,path:'next/output.txt',content:'no write'};
    const prepared=await f.execute(operation);
    assert.ok('approval' in prepared && prepared.approval);
    f.policy.protectedFolders.push(path.join(f.root,'next'));
    denied(await f.execute(operation,prepared.approval.digest));
    f.policy.protectedFolders=['relative/invalid'];
    denied(await f.execute(operation,prepared.approval.digest));
    assert.equal(f.confirmations(),0);
    await assert.rejects(stat(path.join(f.root,'next')),{code:'ENOENT'});
});

test('PC guard rejects destructive shell requests before approval and permits ordinary local commands',async t=>{
    const f=await fixture(t);
    const windows=process.platform==='win32';
    const shell=(script:string) => ({kind:'process' as const,executable:f.nativeShell,
        args:windows?['-NoProfile','-NonInteractive','-Command',script]:['-c',script]});
    const removal=shell(windows ? 'Remove-Item -Recurse -Force data/archive' : 'rm -rf data/archive');
    denied(await f.execute(removal));
    denied(await f.execute(removal,'f'.repeat(64)));
    const read=shell(windows?'Write-Output verified':'echo verified');
    const prepared=await f.execute(read);
    assert.ok('approval' in prepared && prepared.approval,JSON.stringify(prepared));
    f.policy.requireIsolatedCommands=true;
    denied(await f.execute(read,prepared.approval.digest));
    assert.equal(f.confirmations(),0);
    f.policy.requireIsolatedCommands=false;
    const completed=await f.execute(read,prepared.approval.digest);
    assert.ok('result' in completed && completed.result.ok && completed.result.output.includes('verified'));
    assert.equal(f.confirmations(),1);
    assert.equal(await readFile(f.marker,'utf8'),'original');
});
