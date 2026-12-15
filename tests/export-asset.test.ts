import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { MediaJob, Project, Run, User } from '../src/contracts.ts';
import { Store } from '../src/store.ts';
import { describeFile } from '../src/media/files.ts';
import { EditorWorkspaces } from '../src/editor-workspaces.ts';
import type { EditorMount } from '../src/editor-workspace-protocol.ts';
import { executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import { executeTool, type ExecutionApproval, type ExecutionTarget } from '../src/execution/index.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { assetForExport, exportAssetTool } from '../src/orchestration/export-asset.ts';
import { prepareActionBatch, type ActionScope } from '../src/orchestration/action-kernel.ts';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const file=describeFile('sprite.png',png,false);
const jobId='media_'+'d'.repeat(64),destination='game/ArtLocal/player.png';
const args={jobId,path:destination,writeManifest:true};
const call={name:'export_asset',id:'asset',arguments:JSON.stringify(args)};
const run={ownerId:'user',mode:'chat',conversationId:'chat'} as Run;
const user={id:'user'} as User;

async function fixture(t:test.TestContext) {
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-export-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const root=path.join(dir,'workspace');
    await mkdir(root);
    const target:ExecutionTarget={id:'here',kind:'local',nodeId:'local',workspaceRoot:root,commands:[]};
    const job={job_id:jobId,status:'succeeded',conversationId:'chat',outputs:[file],inputs:[file],metrics:{triangles:42},
        type:'image.edit',model:{id:'fixture',revision:'v1',license:'test'},seed:0,params:{prompt:'Blue sky',width:1,height:1},
        created_at:'2026-12-01T12:00:00Z'} as MediaJob;
    let reads=0;
    const service={get:()=>job,file:()=>{reads++;return {bytes:png,file};}};
    const resolve=()=>assetForExport(service,user,run,args);
    const request={target,operationId:'op-asset',signal:AbortSignal.timeout(6000),
        assertWritable:async()=>{},approve:async (_proposal:ExecutionApproval)=>true};
    const execute=(req=request,input:Record<string,unknown>=args,readOnly=false)=>executeTool({...call,arguments:input},
        req,readOnly,true,false,false,false,[],()=>assetForExport(service,user,run,input));
    return {dir,root,job,request,service,resolve,execute,reads:()=>reads};
}

test('export_asset uses a write receipt and creates only approved bytes and their opt-in manifest',async t=>{
    const f=await fixture(t);
    const [action]=prepareActionBatch([call],[exportAssetTool],{} as ActionScope);
    assert.equal(action.effect,'write');
    const denied=await f.execute({...f.request,approve:async a=>{
        assert.equal(a.kind,'write');
        assert.equal(a.digest,sha256(a.detail));
        assert.ok(a.detail.includes(file.sha256)&&a.detail.includes(destination+'.manifest.json'));
        assert.ok(!a.detail.includes(png.toString('base64')));
        return false;
    }});
    assert.equal(denied.denied,true);
    assert.deepEqual(await readdir(f.root),[]);
    assert.equal(f.reads(),0);
    const result=await f.execute();
    assert.equal(result.ok,true);
    assert.deepEqual(result.changedFiles,[destination,destination+'.manifest.json']);
    const output=await readFile(path.join(f.root,destination));
    assert.deepEqual(output,png);
    const manifest=JSON.parse(await readFile(path.join(f.root,destination+'.manifest.json'),'utf8'));
    assert.equal(manifest.output.sha256,sha256(output));
    assert.equal(manifest.inputs[0].sha256,file.sha256);
    assert.equal(manifest.license,'test');
    assert.equal(manifest.seed,0);
    assert.equal(manifest.metrics.triangles,42);
    assert.equal(manifest.prompt,'Blue sky');
    assert.equal(manifest.jobId,jobId);
    assert.equal(result.evidence[0].operationId,f.request.operationId);
    assert.equal(result.evidence[0].outputSha256,sha256(result.output));
    assert.ok(!JSON.stringify(result).includes('Blue sky'));
    await assert.rejects(f.execute(),{code:'MEDIA_EXISTS'});
    assert.equal(f.reads(),1);
    await f.execute(f.request,{jobId,path:'player.png'});
    assert.deepEqual((await readdir(f.root)).sort(),['game','player.png']);
});

test('rejects inaccessible receipts, ambiguous output, unsafe names, stale inputs and mismatched source bytes',async t=>{
    const f=await fixture(t);
    assert.throws(()=>assetForExport(f.service,user,{...run,conversationId:'another'},args),{code:'MEDIA_SOURCE'});
    assert.throws(()=>assetForExport(f.service,{...user,id:'other'},run,args),{code:'MEDIA_SOURCE'});
    f.job.status='failed';
    assert.throws(f.resolve,{code:'MEDIA_SOURCE'});
    f.job.status='succeeded';
    f.job.outputs.push({...file,name:'alt.png'});
    assert.throws(f.resolve,{code:'MEDIA_OUTPUT'});
    assert.equal(assetForExport(f.service,user,run,{...args,outputIndex:1}).operation.file.name,'alt.png');
    f.job.outputs.pop();
    for(const input of [{...args,outputIndex:1},{...args,base64:'unexpected'},...[
        'a.exe','/outside.png','../outside.png','.Git/a.png','bad:name.png','nul.png','../.ssh/private.png','a/../b.png'
    ].map(path=>({...args,path}))])await assert.rejects(f.execute(f.request,input));
    await assert.rejects(f.execute(f.request,args,true));
    await assert.rejects(f.execute({...f.request,target:{...f.request.target,kind:'ssh'}}),{code:'MEDIA_TARGET'});
    await assert.rejects(f.execute({...f.request,approve:async()=>{f.job.seed++;return true;}}),{code:'MEDIA_CHANGED'});
    f.service.file=()=>({bytes:Buffer.from('invalid'),file});
    await assert.rejects(f.execute(),{code:'MEDIA_FORMAT'});
    assert.deepEqual(await readdir(f.root),[]);
});

test('refuses symlinks and never replaces an asset or manifest created during approval',async t=>{
    const f=await fixture(t);
    const first=path.join(f.root,'game');
    if(process.platform!=='win32'){
        await symlink(f.dir,first,'dir');
        await assert.rejects(f.execute(),/Symlinks/);
        await rm(first);
    }
    await mkdir(path.join(first,'ArtLocal'),{recursive:true});
    const manifest=path.join(f.root,destination+'.manifest.json');
    await assert.rejects(f.execute({...f.request,approve:async()=>{await writeFile(manifest,'keep');return true;}}),{code:'MEDIA_EXISTS'});
    assert.equal(await readFile(manifest,'utf8'),'keep');
    assert.deepEqual(await readdir(path.dirname(manifest)),['player.png.manifest.json']);
});

test('editor exports only on negotiated authenticated channel, binding consent and rechecking the file at download',async t=>{
    const f=await fixture(t);
    const store=new Store(path.join(f.dir,'state'));
    const editor=new EditorWorkspaces(store);
    const {user:operator}=store.createUser('Operator','operator');
    const auth={key:'a'.repeat(64),session:'b'.repeat(32),assetExport:true};
    const mount:EditorMount={...await selectedDirectory(f.root),platform:process.platform as EditorMount['platform'],
        host:'fixture',device:'c'.repeat(64),keyDigest:sha256(auth.key)};
    const project={id:'project',ownerId:operator.id} as Project;
    editor.bind(project,mount);store.put('project',project);
    t.after(()=>{editor.revoke(project.id);store.close();});
    const signal=f.request.signal;
    await editor.poll(operator,project.id,{...auth,wait:false,assetExport:false},signal);
    await assert.rejects(f.execute({...f.request,target:editor.target(project,auth.session)!}),{code:'MEDIA_TARGET'});
    await editor.poll(operator,project.id,{...auth,wait:false},signal);
    const target=editor.target(project,auth.session)!;
    let confirmed=false,downloads=0;
    const result=f.execute({...f.request,target});
    for(const approved of [false,true]){
        const job=await editor.poll(operator,project.id,auth,signal);
        assert.ok(job && !!job.approvalDigest===approved);
        assert.equal(job.operation.kind,'export-asset');
        assert.ok(!JSON.stringify(job).includes(png.toString('base64')));
        const value=await executeEditorJob(mount,project.id,job,signal,async()=>{
            await editor.confirm(operator,project.id,{...auth,jobId:job.id});confirmed=true;
        },undefined,async op=>{
            assert.equal(confirmed,true);assert.equal(op.file.name,file.name);downloads++;return png;
        });
        if(!approved)assert.deepEqual(await readdir(f.root),[]);
        editor.complete(operator,project.id,{...auth,jobId:job.id,value});
    }
    assert.equal((await result).ok,true);
    assert.equal(downloads,1);
    assert.deepEqual(await readFile(path.join(f.root,destination)),png);
});

test('editor refuses stale approvals when the destination or guard policy changes',async t=>{
    const f=await fixture(t);
    const mount:EditorMount={...await selectedDirectory(f.root),platform:process.platform as EditorMount['platform'],
        host:'fixture',device:'c'.repeat(64),keyDigest:sha256('a'.repeat(64))};
    const folder=path.join(f.root,'game');
    await mkdir(folder);
    const policy={enableFolderGuard:false,protectedFolders:[] as string[],requireIsolatedCommands:false};
    const execute=(approvalDigest?:string)=>executeEditorJob(mount,'project',{
        id:'job',operationId:'asset',operation:f.resolve().operation,expiresAt:Date.now()+5000,approvalDigest
    },f.request.signal,async()=>assert.fail('stale approval'),()=>policy,async()=>assert.fail('no download'));
    const prepared=await execute();
    assert.ok('approval' in prepared && prepared.approval);
    policy.protectedFolders.push(folder);
    const guarded=await execute(prepared.approval.digest);
    assert.ok('result' in guarded && guarded.result.denied);
    policy.protectedFolders=[];
    await rename(folder,folder+'-old');
    await mkdir(folder);
    const stale=await execute(prepared.approval.digest);
    assert.ok('result' in stale && stale.result.denied);
    assert.deepEqual(await readdir(folder),[]);
});
