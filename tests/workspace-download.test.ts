import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ExecutionRequest, ExecutionTarget } from '../src/execution/types.ts';
import { downloadPolicy, executeDownload, type DownloadOperation } from '../src/execution/download.ts';
import { toolDefinitions } from '../src/execution/index.ts';
import { settingsTools } from '../src/studio/settings-tools.ts';
import { sha256, Workspace } from '../src/execution/workspace.ts';

const url='https://huggingface.co/example/model/resolve/main/model.gguf';
async function fixture(t:test.TestContext) {
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-get-'));
    const root=path.join(dir,'project');
    await mkdir(root);
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const target:ExecutionTarget={id:'gpu',kind:'local',nodeId:'test',workspaceRoot:dir,
        workspaceDownloadHosts:['huggingface.co','us.aws.cdn.hf.co'],commands:[]};
    const operation:DownloadOperation={kind:'download',url,path:'model.gguf',policyDigest:downloadPolicy(target)};
    const req:ExecutionRequest={target,operation,operationId:'new-file',workspace:'project',signal:AbortSignal.timeout(10_000),
        approve:async a=>a.kind==='write' && a.detail.includes(url) && a.detail.includes('model.gguf'),assertWritable:async()=>{}};
    const workspace=new Workspace(root,req.signal);
    const run=(send:NonNullable<Parameters<typeof executeDownload>[3]>,op=operation)=>executeDownload({...req,operation:op},workspace,op,send);
    return {target,dir,root,operation,req,run};
}

test('download is limited to enabled servers, operators and writable child workspaces',async t=>{
    const {target}=await fixture(t);
    const ssh:ExecutionTarget={...target,kind:'ssh'};
    const offer=(server=ssh,readOnly=false,child=true,trusted=true)=>
        toolDefinitions(server,readOnly,true,child,true,trusted).some(x=>x.name==='download_file');
    assert.ok(offer());
    assert.ok(!offer(target) && !offer({...ssh,workspaceDownloadHosts:undefined}) && !offer(ssh,true) &&
        !offer(ssh,false,false) && !offer(ssh,false,true,false));
    assert.ok(settingsTools({id:'owner',role:'admin'},[],[ssh]).some(t=>t.name==='download_file'));
    assert.ok(!settingsTools({id:'guest',role:'viewer'},[],[ssh]).some(t=>t.name==='download_file'));
});

test('direct download validates the approved URL and destination, streams across a signed redirect and seals the receipt',async t=>{
    const {root,run}=await fixture(t);
    const digest=sha256('contents');
    const visited:string[]=[];
    const result=await run(async (input,init,options)=>{
        assert.equal(init?.redirect,'manual');
        assert.equal(options?.boundedBody,true);
        assert.equal(new Headers(init?.headers).get('authorization'),null);
        visited.push(new URL(input).hostname);
        if(visited.length===1)return new Response(null,{status:302,headers:{location:'https://us.aws.cdn.hf.co/item?signature=temporary','x-linked-etag':'"'+digest+'"'}});
        return new Response('contents',{headers:{'content-length':'8'}});
    });
    assert.equal(result.ok,true,result.output);
    assert.deepEqual(visited,['huggingface.co','us.aws.cdn.hf.co']);
    assert.deepEqual(result.data,{beforeSha256:null,sha256:digest,bytes:8,verified:true});
    assert.deepEqual(result.changedFiles,['model.gguf']);
    assert.ok(!JSON.stringify(result).includes('temporary'));
    assert.deepEqual(await readdir(root),['model.gguf']);
    assert.equal(await readFile(path.join(root,'model.gguf'),'utf8'),'contents');
});

test('no contact on denial, path escape, symlink, existing output, origin mismatch or config change',async t=>{
    const {dir,root,run,operation,req}=await fixture(t);
    await symlink(dir,path.join(root,'outside'));
    await writeFile(path.join(root,'exists'),'unchanged');
    let contacted=false;
    const send=async()=>{contacted=true;return new Response('x');};
    for(const entry of [{path:'../escape'},{path:'outside/test'},{path:'exists'},{path:'.ssh/key'},{url:'http://huggingface.co/bad'},
        {url:'https://user@huggingface.co/data'},{url:'https://huggingface.co/data?token=private'},{url:'https://elsewhere.test/data'},
        {url:'https://127.0.0.1/data'},{policyDigest:'wrong'}]) {
        assert.equal((await run(send,{...operation,...entry})).ok,false);
    }
    req.approve=async()=>false;
    assert.equal((await run(send)).denied,true);
    assert.equal(contacted,false);
    assert.equal(await readFile(path.join(root,'exists'),'utf8'),'unchanged');
});

test('a failed hash, a redirect outside policy or a changed directory cannot publish partial bytes',async t=>{
    const {root,run,operation}=await fixture(t);
    assert.equal((await run(async()=>new Response('wrong'),{...operation,sha256:sha256('expected')})).ok,false);
    let calls=0;
    assert.equal((await run(async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://unlisted.test/file'}});})).ok,false);
    assert.equal(calls,1);
    assert.deepEqual(await readdir(root),[]);
    assert.equal((await run(async()=>{
        await rename(root,root+'-old');
        await mkdir(root);
        return new Response('new');
    })).ok,false);
    assert.deepEqual(await readdir(root),[]);
    assert.deepEqual(await readdir(root+'-old'),[]);
});

test('interrupted body resumes only from a validated range of the same version',async t=>{
    const {root,run}=await fixture(t);
    const etag='"immutable-v1"';
    let count=0;
    const result=await run(async(_,init)=>{
        if (++count===1) return new Response('abc',{headers:{etag,'content-length':'6'}});
        const headers=new Headers(init?.headers);
        assert.equal(headers.get('range'),'bytes=3-');
        assert.equal(headers.get('if-range'),etag);
        return new Response('def',{status:206,headers:{etag,'content-range':'bytes 3-5/6'}});
    });
    assert.equal(result.ok,true,result.output);
    assert.equal(await readFile(path.join(root,'model.gguf'),'utf8'),'abcdef');
});

test('cancel after progress removes staging and reports a terminal pre-publication failure',async t=>{
    const {root,req,run}=await fixture(t);
    const stop=new AbortController();
    req.signal=stop.signal;
    let progress='';
    req.onEvent=e=>{progress=e.message;stop.abort();};
    const result=await run(async()=>new Response(new Uint8Array(600*1024),{headers:{'content-length':String(1024**2)}}));
    assert.match(progress,/58\.6%/);
    assert.deepEqual(result.evidence,[]);
    assert.equal(result.ok,false);
    assert.match(result.output,/Nessun file creato/);
    assert.deepEqual(await readdir(root),[]);
});
