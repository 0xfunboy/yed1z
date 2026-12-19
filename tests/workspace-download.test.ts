import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import timers from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { pinnedFetch } from '../src/adapters/vendor/providers/transport.ts';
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

function retryDelays(t:test.TestContext) {
    const delays:number[]=[];
    t.mock.method(timers,'setTimeout',async(ms:number)=>{delays.push(ms);});
    return delays;
}

test('a real socket disconnect resumes at the last accepted byte using the runner transport',async t=>{
    const {root,req,run,operation}=await fixture(t);
    const delays=retryDelays(t);
    const ranges:(string|undefined)[]=[];
    let active:ServerResponse|undefined;
    const origin=createServer((request,response)=>{
        ranges.push(request.headers.range);
        if (ranges.length===1) {
            active=response;
            response.writeHead(200,{'content-length':'6'});
            response.write('abc');
        } else {
            response.writeHead(206,{'content-range':'bytes 3-5/6','content-length':'3'});
            response.end('def');
        }
    });
    origin.listen(0,'127.0.0.1');
    await once(origin,'listening');
    t.after(()=>{origin.closeAllConnections();origin.close();});
    const address=origin.address();
    assert.ok(address && typeof address==='object');
    req.onEvent=()=>{active?.destroy();active=undefined;};
    const result=await run((_,init,options)=>pinnedFetch('http://127.0.0.1:'+address.port,init,options),
        {...operation,sha256:sha256('abcdef')});
    assert.ok(result.ok,result.output);
    assert.deepEqual(delays,[1000]);
    assert.deepEqual(ranges,[undefined,'bytes=3-']);
    assert.equal(await readFile(path.join(root,'model.gguf'),'utf8'),'abcdef');
});

test('download refreshes signed redirects and carries the pending tail and checksum over short CDN ranges',async t=>{
    const {root,req,run}=await fixture(t);
    const delays=retryDelays(t);
    const digest=sha256('abcdefghij');
    let approvals=0;
    req.approve=async()=>{approvals++;return true;};
    const events:string[]=[], ranges:(string|null)[]=[], urls:string[]=[];
    req.onEvent=e=>{events.push(e.message);};
    const result=await run(async(input,init)=>{
        const url=new URL(input);
        if(url.hostname==='huggingface.co') return new Response(null,{status:302,headers:{
            location:'https://us.aws.cdn.hf.co/file?private='+ranges.length,'x-linked-etag':'"'+digest+'"'}});
        urls.push(url.search);
        ranges.push(new Headers(init?.headers).get('range'));
        if (ranges.length===1) return new Response('abc',{headers:{'content-length':'10'}});
        if (ranges.length===2) return new Response(null,{status:429,headers:{'retry-after':'9'}});
        if (ranges.length===3) return new Response('defg',{status:206,headers:{'content-length':'4','content-range':'bytes 3-6/10'}});
        return new Response('hij',{status:206,headers:{'content-range':'bytes 7-9/10'}});
    });
    assert.ok(result.ok,result.output);
    assert.equal(approvals,1);
    assert.deepEqual(delays,[1000,9000]);
    assert.deepEqual(ranges,[null,'bytes=3-','bytes=3-','bytes=7-']);
    assert.deepEqual(urls,['?private=0','?private=1','?private=2','?private=3']);
    assert.ok(!JSON.stringify({result,events}).includes('private='));
    assert.deepEqual(result.data,{beforeSha256:null,sha256:digest,bytes:10,verified:true});
    assert.deepEqual(await readdir(root),['model.gguf']);
    assert.equal(await readFile(path.join(root,'model.gguf'),'utf8'),'abcdefghij');
});

test('large download tolerates separated connection losses without repeating already hashed blocks',async t=>{
    const {root,run,operation}=await fixture(t);
    const delays=retryDelays(t);
    const size=1024**2+3;
    const full=Buffer.concat(Array.from({length:8},(_,i)=>Buffer.alloc(size,65+i)));
    const digest=createHash('sha256').update(full).digest('hex');
    const ranges:(string|null)[]=[];
    const result=await run(async(_,init)=>{
        const start=size*ranges.length;
        ranges.push(new Headers(init?.headers).get('range'));
        const chunk=full.subarray(start,start+size);
        let sent=false;
        const stream=new ReadableStream({
            pull(controller) {
                if (!sent) { sent=true;controller.enqueue(chunk); }
                else if (start+size===full.length) controller.close();
                else controller.error(new Error('socket closed'));
            }
        },{highWaterMark:0});
        const headers=new Headers({'content-length':String(full.length-start)});
        if (start) headers.set('content-range',`bytes ${start}-${full.length-1}/${full.length}`);
        return new Response(stream,{status:start ? 206 : 200,headers});
    },{...operation,sha256:digest});
    assert.ok(result.ok,result.output);
    assert.deepEqual(delays,Array(7).fill(1000));
    assert.deepEqual(ranges,[null,...Array.from({length:7},(_,i)=>'bytes='+size*(i+1)+'-')]);
    assert.deepEqual(result.data,{beforeSha256:null,sha256:digest,bytes:full.length,verified:true});
    assert.deepEqual(await readFile(path.join(root,'model.gguf')),full);
});

test('a different redirect target cannot reuse an unscoped ETag or receive the old If-Range header',async t=>{
    const {root,run}=await fixture(t);
    retryDelays(t);
    const etag='"v1"';
    const validators:(string|null)[]=[];
    let hop=0;
    const result=await run(async(input,init)=>{
        validators.push(new Headers(init?.headers).get('if-range'));
        if (new URL(input).hostname==='huggingface.co')
            return new Response(null,{status:302,headers:{location:'https://us.aws.cdn.hf.co/file'+(++hop)}});
        if (hop===1) return new Response('abc',{headers:{etag,'content-length':'6'}});
        return new Response('xyz',{status:206,headers:{etag,'content-range':'bytes 3-5/6'}});
    });
    assert.equal(result.ok,false);
    assert.deepEqual(validators,[null,null,null,null]);
    assert.deepEqual(await readdir(root),[]);
});

test('unverified interruption, wrong range, changed validator and bad final hash never publish or restart from zero',async t=>{
    const {root,run,operation}=await fixture(t);
    const delays=retryDelays(t);
    const etag='"v1"';
    const result=await run(async()=>new Response('abc',{headers:{'content-length':'6',etag:'W/"v1"'}}));
    assert.equal(result.ok,false);
    assert.deepEqual(delays,[]);
    for (const [status,range,tag,length,data] of [
        [200,'','"v1"',6,'abcdef'],
        [206,'bytes 2-4/6',etag,3,'def'],
        [206,'bytes 3-5/7',etag,3,'def'],
        [206,'bytes 3-5/6','"v2"',3,'def'],
        [206,'bytes 3-5/6',etag,2,'de'],
        [206,'bytes 3-4/6',etag,2,'def'],
        [206,'bytes 3-5/6',etag,3,'bad']
    ] as const) {
        let calls=0;
        const failed=await run(async()=>++calls===1 ? new Response('abc',{headers:{'content-length':'6',etag}}) :
            new Response(data,{status,headers:{'content-range':range,'content-length':String(length),etag:tag}}),
            {...operation,sha256:sha256('abcdef')});
        assert.equal(failed.ok,false);
        assert.equal(calls,2);
        assert.deepEqual(await readdir(root),[]);
    }
});

test('a stalled origin exhausts its consecutive retry budget and releases every response before sleeping',async t=>{
    const {root,run}=await fixture(t);
    const delays=retryDelays(t);
    let closed=0;
    const calls:number[]=[];
    const result=await run(async()=>{
        calls.push(closed);
        return new Response(new ReadableStream({cancel(){closed++;}}),{status:503});
    });
    assert.equal(result.ok,false);
    assert.match(result.output,/HTTP 503/);
    assert.deepEqual(delays,[1000,2000,4000,8000,16000,32000]);
    assert.deepEqual(calls,[0,1,2,3,4,5,6]);
    assert.equal(closed,7);
    assert.deepEqual(await readdir(root),[]);
});

test('cancellation during an origin-requested pause clears staging without waiting or repeating the request',async t=>{
    const {root,run,req}=await fixture(t);
    const controller=new AbortController();
    req.signal=AbortSignal.any([controller.signal,AbortSignal.timeout(2000)]);
    let calls=0;
    req.onEvent=e=>{if(e.message.includes('600 s'))setImmediate(()=>controller.abort());};
    const result=await run(async()=>{
        calls++;
        return new Response(null,{status:429,headers:{'retry-after':'600'}});
    });
    assert.ok(controller.signal.aborted);
    assert.equal(result.ok,false);
    assert.match(result.output,/Nessun file creato/);
    assert.equal(calls,1);
    assert.deepEqual(await readdir(root),[]);
});
