import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { runProcess } from '../src/execution/process.ts';

test('an ungated lifecycle launcher finishes while its detached engine is still running and cannot inherit the runner gate',async t=>{
    // A shell daemonizes an engine after redirecting its normal stdio. An extra pipe inherited
    // by that daemon would prevent ChildProcess.close after the launcher already exited.
    const cwd=await mkdtemp(path.join(tmpdir(),'yed1z-lifecycle-fd-'));
    let engine:number|undefined;
    t.after(async()=>{if(engine)try{process.kill(engine,'SIGTERM');}catch{}await rm(cwd,{recursive:true,force:true});});
    const result=await runProcess(['/bin/sh','-c','sleep 3 </dev/null > /dev/null 2>&1 & echo "$!" > engine.pid'],{cwd,signal:AbortSignal.timeout(2000),timeoutMs:1500});
    engine=Number(await readFile(path.join(cwd,'engine.pid'),'utf8'));
    assert.equal(result.ok,true,JSON.stringify({timedOut:result.timedOut,cancelled:result.cancelled}));
    assert.ok(Number.isSafeInteger(engine) && engine>1);
    assert.doesNotThrow(()=>process.kill(engine!,0));
});

test('a failed journal admission still prevents a gated command from executing',async t=>{
    const cwd=await mkdtemp(path.join(tmpdir(),'yed1z-lifecycle-journal-'));t.after(()=>rm(cwd,{recursive:true,force:true}));
    await assert.rejects(runProcess(['/bin/sh','-c','echo effect > written'],{cwd,signal:AbortSignal.timeout(1500),onProcess:({state})=>{
        if(state==='started')throw new Error('Cannot persist process receipt');
    }}),/Cannot persist/);
    await assert.rejects(readFile(path.join(cwd,'written')), {code:'ENOENT'});
});
