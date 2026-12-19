import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { sshAssetHost } from './ssh-asset-fixture.ts';
import { RunnerJournal } from '../src/execution/runner-journal.ts';
import { executeRemote } from '../src/execution/remote.ts';
import { downloadPolicy } from '../src/execution/download.ts';
import { sha256 } from '../src/execution/workspace.ts';
import type { ExecutionRequest } from '../src/execution/types.ts';

async function fixture(t:test.TestContext) {
    const {root,target,log}=await sshAssetHost(t,['huggingface.co'],true,true);
    await mkdir(path.join(root,'models'));
    const control=new AbortController();
    t.after(()=>control.abort());
    let approved=0;
    const filename='model-001.gguf';
    const request:ExecutionRequest={
        target,workspace:'models',operationId:'op_durable',downloadScope:sha256('owner:project:chat'),
        signal:control.signal,assertWritable:async()=>{},
        operation:{kind:'download',url:'https://huggingface.co/public/'+filename,path:filename,sha256:sha256(filename),
            policyDigest:downloadPolicy(target)},
        approve:async()=>{approved++;return true;}
    };
    const workers=async()=> (await readFile(log+'.worker','utf8')).trim().split('\n').map(l=>JSON.parse(l) as {pid:number;range?:string});
    const partial=async()=>{
        for(let count=0;count<200;count++) {
            await wait(50);
            if(!existsSync(log+'.worker')) continue;
            const files=await readdir(target.runnerStateDirectory!);
            const part=files.find(f=>f.endsWith('.part'));
            if(part && (await stat(path.join(target.runnerStateDirectory!,part))).size===3){
                // A visible write is not yet a durable checkpoint. Interrupt the
                // worker only once its fsync and journal update both completed.
                const journal=new DatabaseSync(path.join(target.runnerStateDirectory!,'receipts.sqlite'),{readOnly:true});
                try {
                    const confirmed=journal.prepare(`SELECT 1 FROM download_stages WHERE k=?
                        AND json_extract(body,'$.prefix.bytes')=3 AND json_extract(body,'$.phase')='running'`);
                    if(confirmed.get(path.basename(part,'.part')))return path.join(target.runnerStateDirectory!,part);
                } finally {journal.close();}
            }
        }
        throw new Error(existsSync(log+'.worker')?'Worker started without a durable partial':'Download worker did not start');
    };
    return {log,request,workers,partial,filename,file:path.join(root,'models',filename),approved:()=>approved,control};
}
for(const phase of ['event','result'])test('durable download recovers SSH loss at '+phase+' without repeating grant or GET',{timeout:20_000},async t=>{
    const f=await fixture(t);
    await writeFile(f.log+'.dropOnce-'+phase,'');
    await writeFile(f.log+'.release','');
    const done=await executeRemote(f.request);
    assert.ok(done.ok,done.output);
    assert.equal(await readFile(f.file,'utf8'),f.filename);
    assert.equal(f.approved(),1);
    assert.equal((await f.workers()).length,1);
    assert.equal((await readFile(f.log,'utf8')).match(/start /gu)?.length,2);
});
for(const fault of ['ok','ignoreRange','changed','corrupt'])test('download worker stopped after fsync · '+fault,{timeout:20_000},async t=>{
    const f=await fixture(t);
    const task=executeRemote(f.request);
    const partial=await f.partial();
    if(fault==='corrupt') await writeFile(partial,'bad');
    else if(fault!=='ok') await writeFile(f.log+'.'+fault,'');
    const worker=(await f.workers())[0];
    process.kill(worker.pid,'SIGKILL');
    const done=await task;
    assert.equal(done.ok,fault==='ok',done.output);
    assert.equal(existsSync(f.file),done.ok);
    assert.equal(f.approved(),1);
    if(fault!=='corrupt')assert.equal((await f.workers())[1].range,'bytes=3-');
    if(done.ok)assert.equal(await readFile(f.file,'utf8'),f.filename);
});
test('revocation before publication leaves the workspace unchanged',{timeout:20_000},async t=>{
    const f=await fixture(t);
    let allowed=true;
    f.request.assertWritable=async()=>{if(!allowed)throw new Error('Revoked');};
    const task=executeRemote(f.request);
    await f.partial();
    allowed=false;
    await writeFile(f.log+'.release','');
    assert.equal((await task).ok,false);
    assert.equal(existsSync(f.file),false);
});
test('a stopped transfer needs a new exact grant before its partial can be reused',{timeout:20_000},async t=>{
    const f=await fixture(t);
    const task=executeRemote(f.request);
    const part=await f.partial();
    f.control.abort();
    assert.equal((await task).ok,false);
    assert.equal(existsSync(f.file),false);
    assert.equal((await stat(part)).size,3);
    const request={...f.request,signal:AbortSignal.timeout(10_000)};
    const denied=await executeRemote({...request,operationId:'op_denied',approve:async()=>false});
    assert.ok(denied.denied);
    assert.equal((await f.workers()).length,1);
    const next=await executeRemote({...request,operationId:'op_new'});
    assert.ok(next.ok,next.output);
    assert.equal(f.approved(),2);
    assert.equal((await f.workers())[1].range,'bytes=3-');
    assert.equal(await readFile(f.file,'utf8'),f.filename);
});
for(const identical of [true,false])test('existing file is never overwritten or attributed to a new transfer · '+identical,{timeout:10_000},async t=>{
    const f=await fixture(t);
    const bytes=identical?f.filename:'conflict';
    await writeFile(f.file,bytes);
    const done=await executeRemote(f.request);
    assert.equal(done.ok,identical,done.output);
    assert.equal(done.changedFiles,undefined);
    assert.equal(await readFile(f.file,'utf8'),bytes);
    assert.equal(existsSync(f.log+'.worker'),false);
});
test('a different partition never reuses a saved partial',{timeout:20_000},async t=>{
    const f=await fixture(t);
    const task=executeRemote(f.request);
    await f.partial();
    f.control.abort();
    assert.equal((await task).ok,false);
    await writeFile(f.log+'.release','');
    const next=await executeRemote({...f.request,operationId:'op_other',downloadScope:sha256('other owner'),signal:AbortSignal.timeout(10_000)});
    assert.ok(next.ok,next.output);
    assert.equal((await f.workers())[1].range,undefined);
    assert.equal(await readFile(f.file,'utf8'),f.filename);
});
test('publisher dies between link and receipt, verification observes exactly one existing file',{timeout:20_000},async t=>{
    const f=await fixture(t);
    await writeFile(f.log+'.crashAtLink','');
    await writeFile(f.log+'.release','');
    const done=await executeRemote(f.request);
    assert.ok(done.ok,done.output);
    assert.equal(done.changedFiles,undefined);
    assert.equal((done.data as {present:boolean}).present,true);
    assert.equal(await readFile(f.file,'utf8'),f.filename);
    assert.equal((await stat(f.file)).nlink,1);
    assert.equal(f.approved(),1);
    assert.equal((await f.workers()).length,1);
});
test('a superseded assignment cannot publish',{timeout:20_000},async t=>{
    const f=await fixture(t);
    const task=executeRemote(f.request);
    await f.partial();
    const journal=new RunnerJournal(f.request.target.runnerStateDirectory!,[]);
    try{journal.fence(2);}finally{journal.close();}
    await writeFile(f.log+'.release','');
    assert.equal((await task).ok,false);
    assert.equal(existsSync(f.file),false);
});
test('missing disk reserve never publishes a file',{timeout:20_000},async t=>{
    const f=await fixture(t);
    await writeFile(f.log+'.full','');
    await writeFile(f.log+'.release','');
    const done=await executeRemote(f.request);
    assert.equal(done.ok,false);
    assert.match(done.output,/spazio/);
    assert.equal(existsSync(f.file),false);
});

test('restart after loss of the coordinator verifies the reservation without replay, then reuses bytes only on a fresh proposal',{timeout:55_000},async t=>{
    const f=await fixture(t);
    const {spawn}=await import('node:child_process');
    const {once}=await import('node:events');
    const {Application}=await import('../src/server.ts');
    const {defaultConfig}=await import('../src/config.ts');
    const directory=path.join(path.dirname(f.log),'coordinator');
    await mkdir(directory);
    const service=spawn(process.execPath,[path.join(import.meta.dirname,'fixtures/download-service.ts'),directory,
        JSON.stringify(f.request.target),f.filename],{stdio:['ignore','ignore','inherit','ipc']});
    t.after(()=>{if(service.exitCode===null&&!service.killed)service.kill('SIGKILL');});
    // A cold coordinator also starts the API and negotiates the SSH approval.
    // Start the ordinary partial-transfer budget only after the actual grant.
    const exit=once(service,'exit');
    const interrupted=exit.then(([code,signal])=>{throw new Error('Coordinator exited before checkpoint: '+(signal??code));});
    const grant=once(service,'message',{signal:AbortSignal.timeout(25_000)});
    const [stage]=await Promise.race([grant,interrupted]);
    assert.equal(stage,'approved');
    const part=await Promise.race([f.partial(),interrupted]);
    assert.ok(service.kill('SIGKILL'));
    assert.equal((await exit)[1],'SIGKILL');
    await writeFile(f.log+'.release','');
    for(let i=0;i<100 && (await stat(part)).size!==f.filename.length;i++)await wait(50);
    assert.equal((await stat(part)).size,f.filename.length);
    assert.equal(existsSync(f.file),false);
    const app=new Application({directory,staticDir:directory,config:{...defaultConfig(),port:0,targets:[],providers:[]}});
    app.config.targets.push(f.request.target);
    t.after(()=>app.close());
    await app.listen();
    const run=()=>app.store.all<import('../src/contracts.ts').Run>('run')[0];
    for(let i=0;i<150 && run().operations?.[0].state!=='reconciled';i++)await wait(50);
    const saved=run();
    assert.equal(saved.operations?.[0].reconciliation?.outcome,'not_applied',saved.phase);
    assert.equal(existsSync(f.file),false);
    assert.equal((await f.workers()).length,1);
    const next=await executeRemote({...f.request,operationId:'op_after_restart',
        downloadScope:sha256(JSON.stringify([saved.ownerId,saved.projectId,saved.conversationId]))});
    assert.ok(next.ok,next.output);
    assert.equal((await f.workers()).length,1);
    assert.equal(f.approved(),1);
    assert.equal(await readFile(f.file,'utf8'),f.filename);
});

test('two chats cannot reserve the same free space. A finished worker releases its reservation',{timeout:20_000},async t=>{
    const f=await fixture(t);
    await writeFile(f.log+'.onefile','');
    const first=executeRemote(f.request);
    await f.partial();
    const name='model-002.gguf';
    const second:ExecutionRequest={...f.request,operationId:'op_second',downloadScope:sha256('another chat'),
        operation:{kind:'download',url:'https://huggingface.co/public/'+name,path:name,sha256:sha256(name),policyDigest:downloadPolicy(f.request.target)}};
    try {
        const result=await executeRemote({...second,signal:AbortSignal.timeout(6000)});
        assert.equal(result.ok,false);
        assert.match(result.output,/Spazio insufficiente per i trasferimenti simultanei/u);
        assert.equal(existsSync(path.join(path.dirname(f.file),name)),false);
    } finally {await writeFile(f.log+'.release','');}
    assert.equal((await first).ok,true);
    const retry=await executeRemote({...second,operationId:'op_second_new'});
    assert.equal(retry.ok,true,retry.output);
});
