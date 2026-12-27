import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { createUploadFile } from '../src/execution/upload-file.ts';
import { AppError, hash } from '../src/util.ts';

async function folder(t:test.TestContext) {
    const root=await realpath(await mkdtemp(path.join(tmpdir(),'yed1z-upload-')));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const parent=path.join(root,'selected');
    await mkdir(parent);
    return {root,parent};
}

test('exclusive publication preserves a competing file or symlink created while the authorized bytes are staged',async t=>{
    const {parent,root}=await folder(t);
    const bytes=Buffer.from([1,0,255]);
    const file=path.join(root,'private');
    await writeFile(file,'original');
    for (const name of ['file','link']) {
        let checks=0;
        const destination=path.join(parent,name);
        await assert.rejects(createUploadFile(parent,name,bytes,hash(bytes),async()=>{
            if (++checks!==2) return;
            if (name==='file') await writeFile(destination,'original',{flag:'wx'});
            else await symlink(file,destination);
        }),{code:'FILE_EXISTS'});
        assert.equal(await readFile(destination,'utf8'),'original');
    }
    assert.equal(await readFile(file,'utf8'),'original');
    assert.deepEqual((await readdir(parent)).sort(),['file','link']);
});

test('authorization withdrawal, digest mismatch and a folder swap leave no published file',async t=>{
    const {parent,root}=await folder(t),bytes=Buffer.from([5,255]);
    await assert.rejects(createUploadFile(parent,'x',bytes,hash(''),async()=>{}),{code:'UPLOAD_DATA'});
    let checks=0;
    await assert.rejects(createUploadFile(parent,'x',bytes,hash(bytes),async()=>{
        if (++checks===2) throw new AppError(403,'FORBIDDEN','Access revoked.');
    }),{code:'FORBIDDEN'});
    assert.deepEqual(await readdir(parent),[]);
    if (process.platform!=='linux') return;
    checks=0;
    const moved=path.join(root,'original');
    await assert.rejects(createUploadFile(parent,'x',bytes,hash(bytes),async()=>{
        if (++checks!==2) return;
        await rename(parent,moved);
        await mkdir(parent);
    }),{code:'WORKSPACE_CHANGED'});
    assert.deepEqual(await readdir(parent),[]);
    assert.deepEqual(await readdir(moved),[]);
});
