import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { desktopDirectory, desktopUpload } from '../vscode/src/desktop-upload.ts';
import { apiPath, GatewayClient } from '../vscode/src/client.ts';
import { isExplorerUpload } from '../web/transport-limits.ts';

const settings = () => ({enableFolderGuard:false,protectedFolders:[],requireIsolatedCommands:false});
const active = () => true;

test('the extension bridge accepts exact Explorer trash paths for project and server menus',()=>{
    for (const [route,file] of [
        ['/api/workbench/servers/configured%3Ahost-1/trash','/home/user/Report à #1.bin'],
        ['/api/workbench/servers/ssh_1/trash','/home/user/root.md'],
        ['/api/projects/demo/files/trash','docs/Read me.md'],
    ]) {
        const query=route+'?'+new URLSearchParams({path:file});
        assert.equal(apiPath(route),route);
        assert.equal(apiPath(query),query);
        assert.throws(()=>apiPath(query+'&path=other'));
        assert.throws(()=>apiPath(query+'&view=explorer'));
        assert.throws(()=>apiPath(query+'%2F..%2Fother'));
        assert.throws(()=>apiPath(route+'?path='+(file.startsWith('/')?'relative':'%2Fabsolute')));
    }
    assert.throws(()=>apiPath('/api/workbench/servers/configured%3Ahost-1/trash%2Fmore'));
});

test('desktop Explorer publishes a binary file once and verifies its receipt', async t => {
    const dir = await realpath(await mkdtemp(path.join(tmpdir(),'editor-upload-')));
    t.after(() => rm(dir,{recursive:true,force:true}));
    await mkdir(path.join(dir,'notes'));
    const bytes = Buffer.from([0,255,1,0,9,65,66]);
    const file = path.join(dir,'notes','dati à.bin');
    const upload = () => desktopUpload(dir,'notes','dati à.bin',bytes.toString('base64'),active,settings);
    assert.deepEqual(await upload(),{path:file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
    await assert.rejects(upload());
    assert.deepEqual(await readFile(file),bytes);
    assert.equal((await desktopUpload(dir,'','empty','',active,settings)).bytes,0);
    assert.deepEqual(await readdir(path.join(dir,'notes')),['dati à.bin']);
});

test('native upload refuses replaced folders, expired selections, links and protected destinations', async t => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(),'editor-upload-')));
    t.after(() => rm(root,{recursive:true,force:true}));
    const target = path.join(root,'docs');
    await mkdir(target);
    const {identity} = await desktopDirectory(root,'docs');
    await rename(target,path.join(root,'old'));
    await mkdir(target);
    await assert.rejects(desktopUpload(root,'docs','note','',active,settings,identity));
    await symlink(target,path.join(root,'link'),'junction');
    for (const [dir,file] of [['link','note'],['../docs','note'],['docs','../file'],['docs','.env'],['docs','.git']])
        await assert.rejects(desktopUpload(root,dir,file,'',active,settings));
    let calls = 0;
    await assert.rejects(desktopUpload(root,'docs','note','',()=>++calls<3,settings));
    await assert.rejects(desktopUpload(root,'docs','note','',active,()=>({...settings(),protectedFolders:[target]})));
    assert.deepEqual(await readdir(target),[]);
});

test('editor limits large JSON transfers to recognized Explorer POST paths', async t => {
    const url = '/api/workbench/servers/configured%3Ahost-1/upload';
    assert.equal(apiPath(url),url);
    assert.equal(isExplorerUpload('POST',url),true);
    assert.equal(isExplorerUpload('POST','/api/projects/demo/files/upload'),true);
    assert.equal(isExplorerUpload('GET',url),false);
    assert.throws(()=>apiPath('/api/workbench/servers/configured%3Ahost-1/upload%2Fmore'));
    const requests:string[] = [];
    t.mock.method(globalThis,'fetch',async (url:string) => { requests.push(url); return new Response('{}'); });
    const client = new GatewayClient('https://editor.invalid','fixture');
    const body = {content:Buffer.alloc(5*1024*1024).toString('base64')};
    const signal = AbortSignal.timeout(2000);
    await client.request('POST',url,body,signal);
    await assert.rejects(client.request('POST','/api/projects/demo/files',body,signal));
    await assert.rejects(client.request('PATCH',url,body,signal));
    assert.deepEqual(requests,['https://editor.invalid'+url]);
});
