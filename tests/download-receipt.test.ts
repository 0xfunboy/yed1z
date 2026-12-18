import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { lstat, mkdir, readdir, rename, symlink, writeFile } from 'node:fs/promises';
import { sshAssetHost } from './ssh-asset-fixture.ts';
import { canonicalWorkspaceResource } from '../src/resource-quarantine.ts';
import { downloadPolicy, type DownloadOperation } from '../src/execution/download.ts';
import { executeRemote } from '../src/execution/remote.ts';
import { RunnerJournal, type RunnerReceipt } from '../src/execution/runner-journal.ts';
import { directoryIdentity } from '../src/execution/workbench-fs.ts';
import { sha256 } from '../src/execution/workspace.ts';

async function fixture(t:test.TestContext) {
    const {root,target}=await sshAssetHost(t,['huggingface.co']);
    const local={...target,kind:'local' as const};
    const journal=new RunnerJournal(target.runnerStateDirectory!,[]);
    t.after(()=>journal.close());
    const workspace='project';
    const dir=path.join(root,workspace);
    await mkdir(dir);
    const resource=await canonicalWorkspaceResource(local,workspace);
    const download:DownloadOperation={kind:'download',url:'https://huggingface.co/public/file',path:'x.gguf',
        sha256:sha256('verified'),policyDigest:downloadPolicy(target)};
    const request={target,workspace,signal:AbortSignal.timeout(10_000),approve:async()=>false,assertWritable:async()=>{}};
    const inspect=async(operationId:string,op=download)=>{
        const result=await executeRemote({...request,operation:{kind:'inspect_download',operationId,actorId:'owner',download:op}});
        assert.ok(result.ok);
        return result.data as RunnerReceipt;
    };
    const admit=(id:string,op=download)=>journal.admit(id,local,workspace,op,resource,1).receipt;
    const orphan=(id:string,legacy=false)=>{
        const receipt=journal.finish(id,undefined,new Error('Control-plane connection closed.'));
        // A completed fixture process, and the previous protocol 2 workspace-wide reservation.
        receipt.runnerPid=2_147_483_647;
        if (legacy) receipt.resource=resource;
        journal.db.prepare('UPDATE receipts SET body=?,workspace_path=? WHERE operation_id=?')
            .run(JSON.stringify(receipt),receipt.resource.path,id);
    };
    return {dir,request,admit,inspect,orphan,download,journal,local,resource};
}

test('SSH cancellation keeps the reply channel alive for the final runner receipt',async t=>{
    const {request,dir,download,journal,inspect}=await fixture(t);
    const stop=new AbortController();
    const result=await executeRemote({...request,operationId:'cancel',operation:download,signal:stop.signal,
        approve:async()=>{stop.abort(); throw new Error('Pending approval cancelled.');}});
    assert.equal(result.ok,false);
    assert.match(result.output,/Nessun file creato/);
    assert.equal(journal.get('cancel')?.state,'failed');
    assert.equal((await inspect('cancel')).state,'failed');
    assert.deepEqual(await readdir(dir),[]);
});

test('reservations permit other shards while blocking the same file and unbounded writes',async t=>{
    const {admit,download,journal,local,resource}=await fixture(t);
    assert.equal(admit('first').resource.path,path.join(resource.path,'x.gguf'));
    admit('other',{...download,path:'y.gguf'});
    const mkdir=journal.admit('folder',local,'project',{kind:'create-directory',path:'more',boundedPath:true},resource,1);
    assert.equal(mkdir.receipt.resource.path,path.join(resource.path,'more'));
    assert.throws(()=>admit('nested',{...download,path:'more/x.gguf'}),{code:'RESOURCE_QUARANTINED'});
    assert.throws(()=>admit('same'),{code:'RESOURCE_QUARANTINED'});
    assert.throws(()=>journal.admit('write',local,'project',{kind:'write',path:'z',content:'x'},resource,1),{code:'RESOURCE_QUARANTINED'});
    assert.throws(()=>admit('invalid',{...download,path:'../x.gguf'}));
});

test('recovery requires the exact download, a stopped executor and observed absence, including legacy receipts',async t=>{
    const {admit,inspect,orphan,download,journal}=await fixture(t);
    admit('old');
    await assert.rejects(inspect('old'),{code:'RUNNER_STILL_RUNNING'});
    orphan('old',true);
    await assert.rejects(inspect('old',{...download,path:'another.gguf'}),{code:'RUNNER_ID_CONFLICT'});
    await assert.rejects(inspect('old',{...download,sha256:sha256('other')}),{code:'RUNNER_ID_CONFLICT'});
    assert.equal(journal.get('old')?.state,'uncertain');
    const recovered=await inspect('old');
    assert.equal(recovered.state,'reconciled');
    assert.equal(recovered.reconciliation?.outcome,'not_applied');
    assert.deepEqual(await inspect('old'),recovered);
    assert.throws(()=>admit('old'),{code:'REMOTE_UNCERTAIN'});
    admit('new');
});

test('existing files require matching SHA-256, with no symlink traversal or replacement',async t=>{
    const {dir,admit,inspect,orphan,download,journal}=await fixture(t);
    const file=path.join(dir,download.path);
    await writeFile(file,'other');
    admit('new');
    orphan('new');
    await assert.rejects(inspect('new'),{code:'RUNNER_RECONCILIATION'});
    assert.equal(journal.get('new')?.state,'uncertain');
    await writeFile(file,'verified');
    const verified=await inspect('new');
    assert.equal(verified.reconciliation?.outcome,'applied');
    const link={...download,path:'link'};
    await symlink(file,path.join(dir,'link'));
    admit('alias',link);
    orphan('alias');
    await assert.rejects(inspect('alias',link),{code:'RUNNER_RECONCILIATION'});
    assert.equal(journal.get('alias')?.state,'uncertain');
});

test('recovery rejects a substituted directory even if the new folder predates the operation',async t=>{
    const {dir,admit,inspect,orphan,download,journal}=await fixture(t);
    const parent=path.join(dir,'weights'),replacement=path.join(dir,'older');
    await mkdir(parent);
    await mkdir(replacement);
    const shard={...download,path:'weights/part'};
    admit('first',shard);
    journal.downloadParent('first',directoryIdentity(await lstat(parent)));
    orphan('first');
    await rename(parent,parent+'.old');
    await rename(replacement,parent);
    await assert.rejects(inspect('first',shard),{code:'RUNNER_RECONCILIATION'});
    assert.equal(journal.get('first')?.state,'uncertain');
});
