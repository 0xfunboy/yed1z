import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Conversation, Run } from '../src/contracts.ts';
import type { InferenceRequest } from '../src/adapters/types.ts';
import { hash, now } from '../src/util.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

for (const json of [false,true]) test('SSH download proposal honors chat refusal before network access via '+(json?'JSON proposals':'native tools'),{timeout:30_000},async t=>{
    const {root,target}=await sshAssetHost(t,['huggingface.co']);
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-chat-download-'));
    const serverPath=path.join(root,'INFERENCE','model');
    await mkdir(serverPath,{recursive:true});
    const calls:InferenceRequest[]=[];
    const args={url:'https://huggingface.co/fixture/model/resolve/main/model.gguf',path:'model.gguf',sha256:'4'.repeat(64)};
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[{id:'http-only-private',label:'Private Provider Label',kind:'openai-compatible',tag:json?'local':'cloud',
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:json ? ['chat'] : ['chat','tools'],
                ...(json && {harnessToolTransport:'json-proposals' as const})}]}]},
        complete:async request=>{
            calls.push(request);
            const first=calls.length===1;
            const answer='Download non autorizzato. Nessun file scaricato.';
            return {
                text:json ? JSON.stringify(first ? {tool:'download_file',arguments:args} : {answer}) : first ? '' : answer,
                toolCalls:!json && first ? [{id:'dl',name:'download_file',arguments:JSON.stringify(args)}] : [],
                usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}
            };
        }});
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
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
        text:'Scarica il modello dal link '+args.url+' e salvalo in '+args.path+' nella cartella corrente.',
        mode:'chat',permissions:{write:false},routeId,webSearch:false,
        routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
    },202);
    let pending:Approval|undefined;
    for (let attempt=0;attempt<700 && !pending;attempt++) {
        pending=app.store.all<Approval>('approval').find(approval=>approval.runId===run.id && approval.status==='pending');
        if (['succeeded','failed','cancelled','interrupted'].includes(app.store.require<Run>('run',run.id).status)) break;
        if(!pending)await wait(25);
    }
    assert.ok(calls.length>0,app.store.require<Run>('run',run.id).error);
    const offered=json ? JSON.stringify(calls[0].messages) : JSON.stringify(calls[0].tools);
    assert.match(offered,/download_file/);
    assert.match(offered,/huggingface\.co/);
    assert.ok(pending,JSON.stringify(app.store.require<Run>('run',run.id).tasks[0].actions));
    assert.equal(pending.kind,'write');
    assert.equal(pending.digest,hash(pending.detail));
    assert.ok(pending.detail.includes(args.sha256)&&pending.detail.includes(args.url)&&pending.detail.includes('INFERENCE/model'));
    assert.deepEqual(await readdir(serverPath),[]);
    app.orchestrator.decide(owner.user,pending.id,false);
    await app.orchestrator.idle(run.id);
    const finished=app.store.require<Run>('run',run.id);
    assert.deepEqual(finished.operations?.map(op=>op.state),['denied']);
    assert.equal(app.store.require<Approval>('approval',pending.id).status,'denied');
    assert.deepEqual(await readdir(serverPath),[]);
});
