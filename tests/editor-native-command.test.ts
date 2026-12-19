import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { editorNativeShell, executeEditorNativeCommand } from '../src/execution/editor-native-command.ts';
import type { ExecutionApproval, ExecutionRequest } from '../src/execution/types.ts';

async function fixture(t:test.TestContext) {
    const root = await realpath(await mkdtemp(path.join(tmpdir(),'yed1z-editor-command-')));
    t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
    const shell = await editorNativeShell();
    assert.ok(shell && path.isAbsolute(shell));
    const cwd = path.join(root,'project','my folder');
    await mkdir(cwd,{recursive:true});
    const approvals:ExecutionApproval[] = [];
    const proposal = (script:string,...args:string[]) => ({
        kind:'process' as const,executable:process.execPath,args:['-e',script,...args],cwd:'my folder',observeChanges:true,timeoutMs:10000
    });
    const run = (operation:ExecutionRequest['operation'],extra:Partial<ExecutionRequest>={}) => executeEditorNativeCommand({
        target:{id:'editor:fixture',nodeId:'editor',kind:'local',workspaceRoot:root,commands:[],workspaceSubdirectoriesOnly:true},
        assertWritable:async()=>{},workspace:'project',operationId:'op_'+ '1'.repeat(32),
        signal:AbortSignal.timeout(15000),operation,approve:async a=>{ approvals.push(a);return true; },...extra
    },shell);
    return {root,cwd,approvals,proposal,run,shell};
}

test('editor native command binds nested Git directories to the proposal and excludes symlinks',async t=>{
    const f=await fixture(t);
    const repo=path.join(f.cwd,'repo');
    await mkdir(repo);
    const command={...f.proposal(''),executable:'git',args:['-C','repo','status','--short']};
    await assert.rejects(f.run(command,{approve:async a=>{
        assert.equal(a.verifiedGitDirectory,true);
        await rename(repo,repo+'-old');
        await mkdir(repo);
        return true;
    }}),/cambiato/);
    await rm(repo,{recursive:true});
    await symlink(f.root,repo,process.platform==='win32'?'junction':'dir');
    const result=await f.run(command,{approve:async a=>{
        assert.equal(a.verifiedGitDirectory,undefined);
        return false;
    }});
    assert.equal(result.denied,true);
});

test('editor native command binds literal argv, shell, folder and explicit approval to the observation', async t=>{
    const f=await fixture(t);
    const literal='spaces and $(echo literal) > file';
    process.env.YED1Z_TEST_EXCLUDE_ENV='fixture';
    t.after(()=>{delete process.env.YED1Z_TEST_EXCLUDE_ENV;});
    const result = await f.run(f.proposal('require("fs").writeFileSync("new.txt",process.argv[1]);console.log(process.argv[1]);console.error(process.env.YED1Z_TEST_EXCLUDE_ENV)',literal));
    assert.equal(result.ok,true);
    assert.equal(result.exitCode,0);
    assert.equal(await readFile(path.join(f.cwd,'new.txt'),'utf8'),literal);
    assert.equal(f.approvals.length,1);
    assert.equal(f.approvals[0].requiresExplicitApproval,true);
    assert.match(f.approvals[0].detail,/senza isolamento/);
    assert.ok(f.approvals[0].detail.includes(f.cwd) && f.approvals[0].detail.includes(literal));
    assert.ok(result.output.includes(literal) && result.output.includes('undefined'));
    assert.equal(result.evidence[0].terminal?.cwd,f.cwd);
    assert.equal(result.evidence[0].terminal?.exitCode,0);
    assert.match(result.evidence[0].operationId!,/^op_/);
    assert.deepEqual(result.changedFiles,['my folder/new.txt']);
    assert.ok(result.evidence.some(x=>x.patch?.path==='my folder/new.txt'));
});

test('native executable lookup before approval never invents an execution receipt',async t=>{
    const f=await fixture(t);
    const result=await f.run({...f.proposal(''),executable:'./yed1z-absent'});
    assert.equal(result.ok,false);
    assert.equal(result.denied,undefined);
    assert.deepEqual(result.data,{notStarted:true,reason:'executable_unavailable'});
    assert.deepEqual(result.evidence,[]);
    assert.match(result.output,/Comando non avviato/);
    assert.equal(f.approvals.length,0);
    if (process.platform!=='win32') {
        const link=path.join(f.cwd,'temporary-program');
        await symlink(process.execPath,link);
        await assert.rejects(f.run({...f.proposal(''),executable:link},{approve:async()=>{
            await rm(link);return true;
        }}),{code:'WORKSPACE_CHANGED'});
    }
});

test('native approval denial, missing operation, changed destination and revocation perform no writes',async t=>{
    const f=await fixture(t);
    const op=f.proposal('require("fs").writeFileSync("never.txt","unexpected")');
    const denied=await f.run(op,{approve:async()=>false});
    assert.equal(denied.denied,true);
    assert.deepEqual(denied.evidence,[]);
    await assert.rejects(f.run(op,{operationId:undefined}));
    await assert.rejects(f.run(op,{workspace:'.'}));
    await assert.rejects(f.run({...op,cwd:'../project'}));
    await assert.rejects(f.run({...op,args:['bad\0value']}));
    assert.equal(f.approvals.length,0);
    let allowed=true;
    await assert.rejects(f.run(op,{approve:async()=>{allowed=false;return true;},assertWritable:async()=>{if(!allowed)throw new Error('revoked');}}),/revoked/);
    await assert.rejects(f.run(op,{approve:async()=>{await rename(f.cwd,f.cwd+'-old');await mkdir(f.cwd);return true;}}),/cambiato/);
    for(const dir of [f.cwd,f.cwd+'-old'])await assert.rejects(stat(path.join(dir,'never.txt')),{code:'ENOENT'});
});

test('native editor process rejects a relinked executable, captures bounded diagnostic output and failure',async t=>{
    const f=await fixture(t);
    if(process.platform!=='win32'){
        const link=path.join(f.cwd,'program');
        await symlink(process.execPath,link);
        await assert.rejects(f.run({...f.proposal(''),executable:link},{approve:async()=>{
            await rename(link,link+'-old');await symlink(f.shell,link);return true;
        }}),/cambiato/);
    }
    const result=await f.run(f.proposal('console.log("a".repeat(150000)); console.error("password=hidden");process.exitCode=19;'));
    assert.equal(result.ok,false);
    assert.equal(result.exitCode,19);
    assert.equal(result.evidence[0].nativeStopConfirmed,undefined);
    assert.ok(result.output.length<=96000);
    assert.doesNotMatch(result.output,/hidden/);
    assert.equal(result.evidence[0].terminal?.outputTruncated,true);
    assert.equal(result.evidence[0].terminal?.exitCode,19);
});

test('native editor process enforces timeouts and cancels an active command tree',async t=>{
    const f=await fixture(t);
    const timeout=await f.run({...f.proposal('setInterval(()=>{},1000)'),timeoutMs:100});
    assert.equal(timeout.ok,false);
    assert.equal(timeout.evidence[0].timedOut,true);
    assert.equal(timeout.evidence[0].nativeStopConfirmed,true);
    const abort = new AbortController();
    const wait = process.platform==='win32' ? 2000 : 700;
    const child = 'const fs=require("fs");fs.writeFileSync("ready","");setTimeout(()=>fs.writeFileSync("late",""),'+wait+')';
    const executing=f.run(f.proposal('require("child_process").spawn(process.execPath,["-e",process.argv[1]])',child),{signal:abort.signal});
    for(let i=0;i<200;i++){
        if(await stat(path.join(f.cwd,'ready')).catch(()=>false))break;
        await delay(20);
    }
    abort.abort();
    const result=await executing;
    assert.equal(result.ok,false);
    assert.equal(result.evidence[0].cancelled,true);
    assert.equal(result.evidence[0].nativeStopConfirmed,true);
    assert.equal(result.evidence[0].timedOut,false);
    await stat(path.join(f.cwd,'ready'));
    await delay(wait+200);
    await assert.rejects(stat(path.join(f.cwd,'late')),{code:'ENOENT'});
});

test('a stopped native shell reports partial output and writes that happened before the timeout',async t=>{
    const f=await fixture(t);
    const args=process.platform==='win32'
        ? ['-NoProfile','-NonInteractive','-Command',"Set-Content -LiteralPath 'partial.txt' -Value 'before'; Write-Output 'partial receipt'; Start-Sleep -Seconds 30"]
        : ['-c',"echo before >partial.txt; echo 'partial receipt'; exec sleep 30"];
    const result=await f.run({...f.proposal(''),executable:f.shell,args,timeoutMs:process.platform==='win32'?4000:500});
    const receipt=result.evidence[0];
    assert.equal(result.ok,false);
    assert.equal(receipt.timedOut,true);
    assert.equal(receipt.nativeStopConfirmed,true);
    assert.match(receipt.terminal?.output??'',/partial receipt/);
    assert.equal(receipt.terminal?.outputTruncated,true);
    assert.equal(receipt.terminal?.cwd,f.cwd);
    assert.deepEqual(result.changedFiles,['my folder/partial.txt']);
    assert.equal(f.approvals.length,1);
});

if (process.platform!=='win32') test('loss of the group check cannot be mistaken for a confirmed stop',async t=>{
    const f=await fixture(t);
    const kill=process.kill;
    t.mock.method(process,'kill',(pid:number,signal:string|number)=>{
        if (pid<0 && signal===0) throw Object.assign(new Error('Probe unavailable'),{code:'EPERM'});
        return kill(pid,signal);
    });
    const result=await f.run({...f.proposal('console.log("nativeStopConfirmed: true");setInterval(()=>{},1000)'),timeoutMs:500});
    assert.equal(result.ok,false);
    assert.equal(result.evidence[0].timedOut,true);
    assert.equal(result.evidence[0].nativeStopConfirmed,false);
    assert.match(result.evidence[0].terminal?.output??'',/nativeStopConfirmed: true/);
    assert.equal(result.evidence[0].terminal?.outputTruncated,true);
    assert.equal(result.changedFiles,undefined);
});

test('editor shell preview and receipt retain script lines and Unicode',async t=>{
    const f=await fixture(t);
    const script=process.platform==='win32'?"Write-Output 'città'\nWrite-Output '東京'":"echo 'città'\necho '東京'";
    const args=process.platform==='win32'?['-NoProfile','-NonInteractive','-Command',script]:['-c',script];
    const result=await f.run({kind:'process',executable:f.shell,args});
    assert.equal(result.ok,true,result.output);
    assert.ok(f.approvals[0].detail.includes(script));
    assert.match(result.evidence[0].terminal?.output??'',/città\r?\n東京/);
});
