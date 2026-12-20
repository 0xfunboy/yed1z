import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ExecutionTarget } from '../src/execution/types.ts';
import { downloadPolicy, executeDownload, type DownloadOperation, type transfer } from '../src/execution/download.ts';
import { sha256, Workspace } from '../src/execution/workspace.ts';
import { localStage } from '../src/orchestration/coordinator-download.ts';

const linux={skip:process.platform!=='linux'};
async function fixture(t:test.TestContext) {
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-coordinator-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const root=path.join(dir,'workspace'),state=path.join(dir,'private'),folder=path.join(root,'models');
    await mkdir(folder,{recursive:true});
    const target:ExecutionTarget={id:'local',kind:'local',nodeId:'test',workspaceRoot:root,
        workspaceDownloadHosts:['huggingface.co'],workspaceDurableDownloads:true,commands:[]};
    const op:DownloadOperation={kind:'download',url:'https://huggingface.co/example/model/resolve/main/example.gguf',
        path:'models/example.gguf',policyDigest:downloadPolicy(target),sha256:sha256('abcdef')};
    const logs:string[]=[];
    const attempt=(send:NonNullable<Parameters<typeof transfer>[4]>,opts:{chat?:string;deny?:boolean;interrupt?:string;revoke?:boolean}={})=>{
        const run={ownerId:'owner',projectId:'project',conversationId:opts.chat??'chat'};
        const controller=new AbortController(),signal=controller.signal;
        let revoked=false;
        const auth=async()=>{if(revoked)throw new Error('revoked');};
        const progress=(message:string)=>{
            logs.push(message);
            if(opts.interrupt && message.includes(opts.interrupt)) controller.abort();
            if(opts.revoke && message.includes('su disco')) revoked=true;
        };
        return executeDownload({operation:op,target,workspace:'.',operationId:randomUUID(),signal,
            approve:async()=>!opts.deny,assertWritable:auth,downloadScope:sha256('session'),
            stageDownload:localStage(state,target,{workspace:'.',request:op},run,signal,auth,progress,send)},
            new Workspace(root,signal),op,send);
    };
    return {folder,state,logs,attempt,op,target};
}
const first=async()=>new Response('abc',{headers:{'content-length':'6'}});
const full=async()=>new Response('abcdef',{headers:{'content-length':'6'}});
test('coordinator survives a disconnected transfer, verifies the saved prefix and reuses the result',linux,async t=>{
    const {folder,state,logs,attempt}=await fixture(t);
    const partial=await attempt(first,{interrupt:'byte ricevuti'});
    assert.equal(partial.ok,false);
    assert.deepEqual(await readdir(folder),[]);
    assert.equal((await readdir(path.join(state,'download-stages'))).length,2);
    let contacted=false;
    const none=async()=>{contacted=true;return full();};
    assert.ok((await attempt(none,{deny:true})).denied);
    assert.equal(contacted,false);
    let otherRange:string|null='';
    await attempt(async(_,init)=>{otherRange=new Headers(init?.headers).get('range');return first();},{chat:'another',interrupt:'byte ricevuti'});
    assert.equal(otherRange,null);
    let range:string|null=null;
    const resumed=await attempt(async(_,init)=>{
        range=new Headers(init?.headers).get('range');
        return new Response('def',{status:206,headers:{'content-range':'bytes 3-5/6','content-length':'3'}});
    });
    assert.equal(resumed.ok,true,resumed.output);
    assert.equal(range,'bytes=3-');
    assert.match(logs.join(' '),/3 \/ 6 byte ricevuti.*verifica di 3 byte.*verifica SHA-256 su disco/u);
    assert.equal(await readFile(path.join(folder,'example.gguf'),'utf8'),'abcdef');
    assert.match((await attempt(none)).output,/già presente/);
    assert.equal(contacted,false);
});
test('root and external partial files stay protected, even with an allowed host',linux,async t=>{
    const {folder,attempt,op,target}=await fixture(t);
    let contacted=false;
    const none=async()=>{contacted=true;return full();};
    await writeFile(path.join(folder,'example.gguf.part'),'other process');
    assert.match((await attempt(none)).output,/parziale esterno/);
    op.path='example.gguf';
    assert.equal((await attempt(none)).ok,false);
    op.path='models/new.gguf';
    target.workspaceDurableDownloads=false;
    assert.equal((await attempt(none)).ok,false);
    assert.equal(contacted,false);
    assert.deepEqual(await readdir(folder),['example.gguf.part']);
});
test('a tampered prefix, wrong checksum or revoked grant cannot publish a file',linux,async t=>{
    const {folder,state,attempt}=await fixture(t);
    await attempt(first,{interrupt:'byte ricevuti'});
    const root=path.join(state,'download-stages');
    await writeFile(path.join(root,(await readdir(root)).find(n=>n.endsWith('.part'))!),'xxx');
    const invalid=await attempt(full);
    assert.match(invalid.output,/Impronta/);
    assert.deepEqual(await readdir(root),[]);
    assert.equal((await attempt(async()=>new Response('wrong'))).ok,false);
    assert.deepEqual(await readdir(root),[]);
    assert.equal((await attempt(full,{revoke:true})).ok,false);
    assert.deepEqual(await readdir(folder),[]);
    assert.equal((await attempt(full)).ok,true);
});
