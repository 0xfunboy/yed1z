import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rename,rm,symlink,utimes,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {verifyWeight} from './verify.ts';

test('a replaced weight cannot reuse verification of equal size and mtime',async t=>{
    const cache=await mkdtemp(join(tmpdir(),'media-check-'));
    t.after(()=>rm(cache,{recursive:true,force:true}));
    const path=join(cache,'model');
    const signal=new AbortController().signal;
    const expected={sha256:createHash('sha256').update('good').digest('hex'),bytes:4};
    const verify=()=>verifyWeight(path,expected,cache,signal);
    await writeFile(path,'good');
    await utimes(path,1,1);
    await verify();
    await verify();
    await writeFile(path+'.new','oops');
    await utimes(path+'.new',1,1);
    await rename(path+'.new',path);
    await assert.rejects(verify(),/digest/);
    await rm(path);
    await writeFile(path+'.new','good');
    await symlink(path+'.new',path);
    await assert.rejects(verify(),/Wrong model file/);
});
