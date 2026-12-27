import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { sshAssetHost } from './ssh-asset-fixture.ts';
import { Store } from '../src/store.ts';
import { defaultConfig } from '../src/config.ts';
import { WorkbenchServers } from '../src/workbench-servers.ts';
import { WorkbenchFileOperations } from '../src/workbench-file-operations.ts';
import { hash, now } from '../src/util.ts';
import { executeRemote } from '../src/execution/remote.ts';

async function fixture(t:test.TestContext) {
    const {root,log,target}=await sshAssetHost(t);
    const store=new Store(path.join(path.dirname(root),'state'));
    t.after(()=>store.close());
    const servers=new WorkbenchServers(store,{...defaultConfig(),targets:[target],nodes:[]});
    const {user}=store.createUser('Operator','admin');
    const signal=AbortSignal.timeout(30_000);
    const upload=(name:string,bytes:Buffer,parent=root)=>servers.uploadFile(user,{serverId:'configured:gpu'},
        {parent,name,content:bytes.toString('base64')},signal);
    return {root,log,target,store,user,servers,signal,upload};
}

test('SSH Explorer trash requires a capable runner and reserves the individual file at a browsing root',async t=>{
    const f=await fixture(t),files=new WorkbenchFileOperations(f.servers),selection={serverId:'configured:gpu'};
    const filename=path.join(f.root,'report.txt');
    await writeFile(filename,'recoverable');
    const entry=await files.inspect(f.user,selection,filename,f.signal);
    const trash=()=>files.trash(f.user,selection,{path:filename,identity:entry.identity},f.signal);
    await writeFile(f.log+'.trash','');
    await writeFile(f.log+'.legacyTrash','');
    await assert.rejects(trash(),{code:'RUNNER_TRASH_REQUIRED'});
    assert.equal(await readFile(filename,'utf8'),'recoverable');
    await rm(f.log+'.legacyTrash');
    const moved=await trash();
    assert.equal(await readFile(moved.trashPath,'utf8'),'recoverable');
    const [receipt]=f.store.all<{id:string}>('file-operation');
    const result=await executeRemote({target:f.target,workspace:'.',operation:{kind:'receipt',operationId:receipt.id},
        signal:f.signal,approve:async()=>false});
    assert.equal((result.data as any).resource.path,filename);
    assert.equal((result.data as any).state,'succeeded');
});

test('SSH uploads use chunked, bounded transfers and durable receipts for server and project destinations',async t=>{
    const f=await fixture(t),bytes=Buffer.alloc(5*1024*1024,0xa5),name='server.bin';
    assert.deepEqual(await f.upload(name,bytes),{path:path.join(f.root,name),bytes:bytes.length,sha256:hash(bytes)});
    assert.deepEqual(await readFile(path.join(f.root,name)),bytes);
    await assert.rejects(f.upload(name,Buffer.alloc(0)),{code:'FILE_EXISTS'});
    assert.deepEqual(await readFile(path.join(f.root,name)),bytes);
    const log=await readFile(f.log,'utf8');
    assert.match(log,/asset-chunk/);
    assert.ok(log.trim().split('\n').every(line=>Number(line.split(' ')[1])<300_000));
    const [entry]=f.store.all<{id:string;status:string}>('file-operation').filter(entry=>entry.status==='succeeded');
    const receipt=await executeRemote({target:f.target,operation:{kind:'receipt',operationId:entry.id},workspace:'.',
        signal:f.signal,approve:async()=>false});
    assert.equal((receipt.data as {state:string}).state,'succeeded');
    assert.ok(JSON.stringify(receipt.data).length<5000);
    await mkdir(path.join(f.root,'project'));
    const project={id:'p',ownerId:f.user.id,memberIds:[],name:'Project',description:'',routes:{},verifyRecipeIds:[],
        createdAt:now(),updatedAt:now(),targetId:f.target.id,workspace:'project',serverId:'configured:gpu'};
    f.store.put('project',project);
    const parent=path.join(f.root,'project'),empty=path.join(parent,'empty');
    const result=await f.servers.uploadFile(f.user,{projectId:project.id},{parent,name:'empty',content:''},f.signal);
    assert.deepEqual(result,{path:empty,bytes:0,sha256:hash('')});
    assert.deepEqual(await readFile(empty),Buffer.alloc(0));
    await assert.rejects(f.upload('forbidden',bytes,path.join(f.root,'journal')),{code:'RUNNER_STATE_PROTECTED'});
});

test('SSH upload refuses legacy runners before transmission and rejects corrupted chunks without publishing',async t=>{
    const f=await fixture(t),bytes=Buffer.alloc(1_000_000,42);
    await writeFile(f.log+'.legacyUpload','');
    await assert.rejects(f.upload('legacy',bytes),{code:'RUNNER_UPLOAD_REQUIRED'});
    assert.doesNotMatch(await readFile(f.log,'utf8'),/asset-chunk|asset-decision/);
    await rm(f.log+'.legacyUpload');
    await writeFile(f.log+'.corrupt','');
    await assert.rejects(f.upload('corrupt',bytes),{code:'UPLOAD_DATA'});
    assert.deepEqual(await readdir(f.root),['journal']);
    assert.equal(f.store.all<{status:string}>('file-operation')[0].status,'failed');
});

test('SSH upload recovers a lost reply from the matching terminal receipt without replaying the operation',async t=>{
    const f=await fixture(t),bytes=Buffer.from('private bytes'),file=path.join(f.root,'result');
    await writeFile(f.log+'.dropUpload','');
    assert.deepEqual(await f.upload('result',bytes),{path:file,bytes:bytes.length,sha256:hash(bytes)});
    assert.deepEqual(await readFile(file),bytes);
    assert.equal((await readFile(f.log,'utf8')).match(/asset-decision/g)?.length,1);
    assert.deepEqual(f.store.all<{status:string}>('file-operation').map(entry=>entry.status),['succeeded']);
});

test('an unverifiable SSH success quarantines only the admitted file and cannot be replayed automatically',async t=>{
    const f=await fixture(t),bytes=Buffer.from('original');
    await writeFile(f.log+'.badHash','');
    await assert.rejects(f.upload('unconfirmed',bytes),{code:'UPLOAD_UNCERTAIN'});
    await rm(f.log+'.badHash');
    assert.equal(f.store.all<{status:string}>('file-operation')[0].status,'uncertain');
    await assert.rejects(f.upload('unconfirmed',Buffer.alloc(0)),{code:'RESOURCE_QUARANTINED'});
    assert.deepEqual(await readFile(path.join(f.root,'unconfirmed')),bytes);
    assert.equal((await f.upload('sibling',Buffer.alloc(0))).bytes,0);
});
