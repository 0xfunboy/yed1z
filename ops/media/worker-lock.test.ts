import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmodSync,closeSync,existsSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {hostname,tmpdir} from 'node:os';
import {join} from 'node:path';
import {test,type TestContext} from 'node:test';
import {acquireMediaLock} from './worker-lock.ts';

function workspace(t:TestContext){
    const dir=mkdtempSync(join(tmpdir(),'yed1z-worker-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    return {dir,identity:join(dir,'worker-host'),lock:join(dir,'runtime.lock')};
}

test('the executor pins the intended host before it creates or locks any file',t=>{
    const {dir,identity,lock}=workspace(t);
    assert.throws(()=>acquireMediaLock(dir));
    writeFileSync(identity,hostname()+'\nother');
    assert.throws(()=>acquireMediaLock(dir),/Incorrect worker/);
    writeFileSync(identity,hostname());
    chmodSync(identity,0o666);
    assert.throws(()=>acquireMediaLock(dir),/Invalid worker file/);
    assert.equal(existsSync(lock),false);
    chmodSync(identity,0o600);
    symlinkSync(identity,lock);
    assert.throws(()=>acquireMediaLock(dir));
    rmSync(lock);
    rmSync(identity);
    writeFileSync(lock,hostname());
    symlinkSync(lock,identity);
    assert.throws(()=>acquireMediaLock(dir));
});

test('the same runtime lock fences competing executors and the independent coordinator probe',t=>{
    const {dir,identity,lock}=workspace(t);
    writeFileSync(identity,hostname()+'\n',{mode:0o600});
    const probe=()=>spawnSync('/usr/bin/flock',['-n',lock,'/usr/bin/true']).status;
    const fd=acquireMediaLock(dir);
    try{
        assert.equal(probe(),1);
        assert.throws(()=>acquireMediaLock(dir),/GPU busy/);
        assert.equal(probe(),1);
    } finally {closeSync(fd);}
    assert.equal(probe(),0);
    closeSync(acquireMediaLock(dir));
});
