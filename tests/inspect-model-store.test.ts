import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Message } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Conversation, Evidence, Run } from '../src/contracts.ts';
import { Application } from '../src/server.ts';
import { now } from '../src/util.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

for (const json of [false,true]) test('SSH model store checks an existing shard once from an engine chat via '+
    (json?'JSON proposals':'native tools'), {timeout:45_000}, async t=>{
    const {root,target,log}=await sshAssetHost(t,['huggingface.co']);
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-inspect-model-'));
    const serverPath=path.join(root,'INFERENCE','engine');
    const modelRoot=path.join(root,'MODELS');
    const file='Family/Quant/part-00001-of-00005.gguf';
    const bytes=Buffer.from('GGUF\x00\xffprivate-binary-payload','latin1');
    const sha256=createHash('sha256').update(bytes).digest('hex');
    await mkdir(serverPath,{recursive:true});
    await mkdir(path.dirname(path.join(modelRoot,file)),{recursive:true});
    await writeFile(path.join(modelRoot,file),bytes);
    const sequence=[
        {tool:'list_files',arguments:{directory:'.',destination:'models'}},
        {tool:'inspect_file',arguments:{path:file,destination:'models',sha256}}
    ];
    const prompts:Message[][]=[];
    const answer='Il file '+file+' è già presente nell’archivio modelli. SHA-256 verificato. Nessun download necessario.';
    let registry='';
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        modelRoots:{[target.nodeId]:modelRoot},
        providers:[{id:'fixture',label:'Fixture',kind:'openai-compatible',tag:json?'local':'cloud',
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:json?['chat']:['chat','tools'],
                ...(json && {harnessToolTransport:'json-proposals' as const})}]}]},
        complete:async request=>{
            const step=sequence[prompts.length];
            if (!prompts.length) registry=JSON.stringify(json?request.messages:request.tools);
            prompts.push(structuredClone(request.messages));
            return {
                text:json?JSON.stringify(step ?? {answer}):step?'':answer,
                toolCalls:!json && step?[{id:'read'+prompts.length,name:step.tool,arguments:JSON.stringify(step.arguments)}]:[],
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
        text:'continua, controlla lo stato dei dowload, recupera eventuali fallimenti',mode:'chat',permissions:{write:true},routeId,
        webSearch:false,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
    },202);
    await app.orchestrator.idle(run.id);
    const finished=app.store.require<Run>('run',run.id);
    assert.equal(finished.status,'succeeded',JSON.stringify({error:finished.error,actions:finished.tasks[0].actions}));
    assert.match(registry,/inspect_file/);
    assert.match(registry,/list_files/);
    assert.match(registry,/destination/);
    assert.ok(JSON.stringify(prompts[0]).includes(modelRoot));
    // A slow host can cross the pipeline's foreground grace period. Only
    // that pending hash permits a fourth call, after the real receipt settles.
    const pending=JSON.stringify(prompts[2]).includes('Operation queued or in progress');
    assert.equal(prompts.length,pending ? 4 : 3,JSON.stringify(finished.tasks[0].actions));
    assert.doesNotMatch(JSON.stringify(prompts.at(-1)),/Operation queued or in progress/);
    const receipts=app.store.all<Evidence>('evidence').filter(e=>e.runId===run.id && e.kind==='tool');
    assert.equal(receipts.length,2);
    const listing=receipts.find(e=>e.title==='list_files');
    const inspection=receipts.find(e=>e.title==='inspect_file');
    assert.ok(listing?.ok && inspection?.ok);
    assert.deepEqual(finished.tasks[0].actions?.map(action=>action.evidenceId),[listing.id,inspection.id]);
    assert.match(listing.output,/Family/);
    assert.match(JSON.stringify(prompts[1]),/Family/);
    assert.deepEqual(listing.details?.readScope,{directory:'.',destination:'models'});
    assert.deepEqual(inspection.details?.readScope,{path:file,destination:'models'});
    assert.deepEqual(JSON.parse(inspection.output),{path:file,bytes:bytes.length,sha256,matches:true});
    assert.ok(JSON.stringify(prompts.at(-1)).includes(inspection.id));
    assert.ok(JSON.stringify(prompts.at(-1)).includes(sha256));
    assert.doesNotMatch(JSON.stringify(prompts),/private-binary-payload/);
    assert.equal(finished.operations?.length ?? 0,0);
    assert.equal(app.store.all<Approval>('approval').filter(a=>a.runId===run.id).length,0);
    assert.doesNotMatch(await readFile(log,'utf8'),/^approval /mu);
    assert.deepEqual(await readdir(serverPath),[]);
    assert.deepEqual(await readdir(path.dirname(path.join(modelRoot,file))),[path.basename(file)]);
    assert.deepEqual(await readFile(path.join(modelRoot,file)),bytes);
    assert.equal(app.store.require<Conversation>('conversation',conversation.id).messages.at(-1)!.text,answer);
});
