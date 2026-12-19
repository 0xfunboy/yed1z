import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type { Message } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Conversation, Run } from '../src/contracts.ts';
import { Application } from '../src/server.ts';
import { hash, now } from '../src/util.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

for (const [shared,durable] of [[false,false],[true,false],[true,true]]) test(durable?'durable pinned downloads in the shared store preserve explicit approvals and per-file receipts':shared
    ? 'a shared model download disconnected before consent does not interrupt sibling files'
    : 'five SSH downloads prompt together, run two at a time and overlap a chat read', {timeout:45_000}, async t=>{
    const {root,target,log}=await sshAssetHost(t,['huggingface.co'],true,durable);
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-overlap-'));
    const serverPath=path.join(root,'engine');
    const destination=shared?'MODELS':'engine';
    const output=path.join(root,destination);
    await mkdir(serverPath);
    if (shared) await mkdir(output);
    await writeFile(path.join(serverPath,'README.md'),'independent-read-verified');
    const downloads=['part1','part2','part3','part4','part5'].map(id=>({id,name:'download_file',arguments:JSON.stringify({
        path:id+'.gguf',sha256:hash(id+'.gguf'),url:'https://huggingface.co/fixture/model/resolve/main/'+id+'.gguf',
        ...(shared && {destination:'models'})
    })}));
    const read={id:'read',name:'read_file',arguments:JSON.stringify({path:'README.md'})};
    const prompts:Message[][]=[];
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        ...(shared && {modelRoots:{[target.nodeId]:output}}),
        providers:[{id:'overlap',label:'Fixture',kind:'openai-compatible',tag:'local',
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:['chat','tools']}]}]},
        complete:async request=>{
            // Snapshot exactly what the model saw before the next collection pass.
            prompts.push(structuredClone(request.messages));
            const round=prompts.length;
            return {
                text:round<3?'':round===3?'Conclusione prematura.':shared
                    ? 'README letto. Tre download verificati, uno rifiutato e uno non avviato.'
                    : 'README letto. Quattro download verificati e uno rifiutato.',
                toolCalls:round===1?downloads:round===2?[read]:[],
                usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}
            };
        }});
    t.after(async()=>{ await app.close(); await rm(directory,{force:true,recursive:true}); });
    const owner=app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const routeId=app.catalog.models(owner.user)[0]!.id;
    const port=await app.listen();
    app.config.targets.push(target);
    async function post<T>(endpoint:string,body:unknown,status:number):Promise<T> {
        const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:'POST',
            headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
        const data=await response.json();
        assert.equal(response.status,status,JSON.stringify(data));
        return data as T;
    }
    const {conversation}=await post<{conversation:Conversation}>('workbench/servers/configured%3A'+target.id+'/conversations',
        {routeId,serverPath},201);
    const run=await post<Run>('conversations/'+conversation.id+'/messages',{
        text:'Scarica tutti i file del modello e intanto leggi README.md.',mode:'chat',permissions:{write:shared},routeId,
        webSearch:false,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
    },202);
    const current=()=>app.store.require<Run>('run',run.id);
    const pending=()=>app.store.all<Approval>('approval').filter(a=>a.runId===run.id && a.status==='pending');
    const receipt=(messages:Message[],id:string)=>{
        const rows=messages.filter(m=>m.role==='tool' && m.toolCallId===id);
        assert.equal(rows.length,1,'one result for '+id);
        return JSON.parse(rows[0]!.content);
    };
    try {
        for (let attempt=0;attempt<800 && app.orchestrator.active.has(run.id) && (pending().length<5 || prompts.length<3);attempt++) await wait(25);
        const approvals=pending();
        assert.equal(approvals.length,5,current().error);
        assert.equal(new Set(approvals.map(a=>a.operationId)).size,5);
        for (const a of approvals) {
            const op=current().operations?.find(op=>op.id===a.operationId)!;
            const {path,url,sha256}=op.download!.request;
            assert.deepEqual(a.download,{targetId:target.id,workspace:destination,path,url,sha256});
            assert.equal(a.digest,hash(a.detail));
            assert.equal(op.download!.queued,true);
        }
        assert.equal(prompts.length,3,'read must finish before any download is authorized');
        assert.deepEqual(current().operations?.map(op=>op.state),Array(5).fill('awaiting_approval'));
        for (const prompt of prompts.slice(1)) for (const {id} of downloads)
            assert.equal(receipt(prompt,id).status,'pending');
        assert.match(receipt(prompts[2]!,read.id).output,/independent-read-verified/);
        const approved=(name:string)=>name!=='part3.gguf';
        for (const a of approvals.reverse()) app.orchestrator.decide(owner.user,a.id,approved(a.download!.path));
        for (let attempt=0;attempt<400 && current().operations?.filter(op=>op.state==='running').length!==2;attempt++) await wait(25);
        const started=current().operations!;
        assert.equal(started.filter(op=>op.state==='running').length,2,JSON.stringify(started));
        assert.equal(started.filter(op=>op.state==='dispatched' && op.download?.queued).length,2);
        assert.equal(started.find(op=>op.download?.request.path==='part3.gguf')?.state,'denied');
        assert.equal(pending().length,0);
        const dropped=shared ? started.find(op=>op.state==='dispatched')!.download!.request.path : undefined;
        if (dropped) await writeFile(log+'.drop',dropped);
        const succeeded=(name:string)=>approved(name) && name!==dropped;
        await writeFile(log+'.release','');
        await app.orchestrator.idle(run.id);
        const finished=current();
        assert.equal(finished.delivery?.status,'partial');
        assert.equal(finished.delivery?.expected,5);
        assert.equal(finished.delivery?.verified,shared ? 3 : 4);
        assert.equal(prompts.length,4,finished.error);
        const last=prompts.at(-1)!;
        for (const {id} of downloads) {
            const result=receipt(last,id);
            const name=id+'.gguf';
            assert.equal(result.status,name===dropped?'failed':approved(name)?'succeeded':'denied',JSON.stringify(result));
            assert.equal(result.ok,succeeded(name));
            if(name===dropped)assert.match(result.output,/Download non avviato/);
            if(result.ok)assert.equal(await readFile(path.join(output,name),'utf8'),name);
            assert.ok(result.evidenceId);
            assert.equal(result.evidenceId,finished.operations?.find(op=>op.download?.request.path===id+'.gguf')?.evidenceId);
        }
        assert.doesNotMatch(JSON.stringify(last),/Transfer or approval pending/);
        const answer=app.store.require<Conversation>('conversation',conversation.id).messages.at(-1)!.text;
        assert.doesNotMatch(answer,/Conclusione prematura/);
        assert.match(answer,/rifiutat/iu);
        for (const a of approvals) {
            const consumed=app.store.require<Approval>('approval',a.id).consumedByOperationId;
            assert.equal(consumed,succeeded(a.download!.path)?a.operationId:undefined);
        }
        assert.equal(pending().length,0);
        assert.equal(app.orchestrator.approvalWaiters.size,0);
        assert.ok(!app.orchestrator.active.has(run.id));
        const files=downloads.map(item=>item.id+'.gguf').filter(succeeded);
        assert.deepEqual((await readdir(output)).sort(),shared ? files : ['README.md',...files]);
        // Only approved downloads reach the remote handoff. No second confirmation.
        if(durable)assert.ok(((await readFile(log,'utf8')).match(/^renewal /gmu)?.length??0)>=files.length*2);
        assert.equal((await readFile(log,'utf8')).match(/^approval /gmu)?.length,files.length);
    } finally {
        if (app.orchestrator.active.has(run.id)) {
            app.orchestrator.control(owner.user,run.id,'cancel');
            await app.orchestrator.idle(run.id);
        }
    }
});

test('SSH download disconnect distinguishes transport loss before and after the approval write',async t=>{
    const {executeRemote}=await import('../src/execution/remote.ts');
    const {downloadPolicy}=await import('../src/execution/download.ts');
    const {root,target,log}=await sshAssetHost(t,['huggingface.co'],true);
    await mkdir(path.join(root,'models'));
    await writeFile(log+'.drop','before.gguf');
    await writeFile(log+'.dropAfter','');
    await writeFile(log+'.release','');
    let asked=0;
    const run=(id:string)=>executeRemote({target,workspace:'models',operationId:id,signal:AbortSignal.timeout(15000),
        approve:async()=>{asked++;return true;},assertWritable:async()=>{},
        operation:{kind:'download',url:'https://huggingface.co/example/'+id+'.gguf',path:id+'.gguf',
            sha256:hash(id+'.gguf'),policyDigest:downloadPolicy(target)}});
    const before=await run('before');
    assert.equal(before.ok,false);
    assert.match(before.output,/Download non avviato/u);
    assert.equal(asked,0);
    assert.deepEqual(await readdir(path.join(root,'models')),[]);
    await assert.rejects(run('after'),{code:'REMOTE_UNCERTAIN'});
    assert.equal(asked,1);
    assert.equal(await readFile(path.join(root,'models','after.gguf'),'utf8'),'after.gguf');
});
