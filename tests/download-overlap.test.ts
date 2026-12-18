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
import { now } from '../src/util.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

test('two SSH downloads overlap a chat read and settle before the final answer', {timeout:45_000}, async t=>{
    const {root,target,log}=await sshAssetHost(t,['huggingface.co']);
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-overlap-'));
    const serverPath=path.join(root,'engine');
    await mkdir(serverPath);
    await writeFile(path.join(serverPath,'README.md'),'independent-read-verified');
    const downloads=['part1','part2'].map(id=>({id,name:'download_file',arguments:JSON.stringify({
        path:id+'.gguf',url:'https://huggingface.co/fixture/model/resolve/main/'+id+'.gguf'
    })}));
    const read={id:'read',name:'read_file',arguments:JSON.stringify({path:'README.md'})};
    const prompts:Message[][]=[];
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[{id:'overlap',label:'Fixture',kind:'openai-compatible',tag:'local',
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:['chat','tools']}]}]},
        complete:async request=>{
            // Snapshot exactly what the model saw before the next collection pass.
            prompts.push(structuredClone(request.messages));
            const round=prompts.length;
            return {
                text:round<3?'':round===3?'Conclusione prematura.':'README letto. Entrambi i download sono stati rifiutati.',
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
        text:'Scarica entrambi i file del modello e intanto leggi README.md.',mode:'chat',permissions:{write:false},routeId,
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
        for (let attempt=0;attempt<800 && app.orchestrator.active.has(run.id) && (pending().length<2 || prompts.length<3);attempt++) await wait(25);
        const approvals=pending();
        assert.equal(approvals.length,2,current().error);
        assert.equal(prompts.length,3,'read must finish before either download is authorized');
        assert.deepEqual(current().operations?.map(op=>op.state),['awaiting_approval','awaiting_approval']);
        for (const prompt of prompts.slice(1)) for (const {id} of downloads)
            assert.equal(receipt(prompt,id).status,'pending');
        assert.match(receipt(prompts[2]!,read.id).output,/independent-read-verified/);
        for (const approval of approvals.reverse()) app.orchestrator.decide(owner.user,approval.id,false);
        await app.orchestrator.idle(run.id);
        const finished=current();
        assert.equal(prompts.length,4,finished.error);
        const last=prompts.at(-1)!;
        for (const {id} of downloads) {
            const result=receipt(last,id);
            assert.equal(result.status,'denied');
            assert.equal(result.ok,false);
            assert.ok(result.evidenceId);
            assert.equal(result.evidenceId,finished.operations?.find(op=>op.download?.request.path===id+'.gguf')?.evidenceId);
        }
        assert.doesNotMatch(JSON.stringify(last),/Transfer or approval pending/);
        const answer=app.store.require<Conversation>('conversation',conversation.id).messages.at(-1)!.text;
        assert.doesNotMatch(answer,/Conclusione prematura/);
        assert.match(answer,/rifiutat/iu);
        assert.deepEqual(finished.operations?.map(op=>op.state),['denied','denied']);
        assert.equal(pending().length,0);
        assert.equal(app.orchestrator.approvalWaiters.size,0);
        assert.ok(!app.orchestrator.active.has(run.id));
        assert.deepEqual(await readdir(serverPath),['README.md']);
        // The SSH fixture refuses any approved network transfer. Each denial is sent exactly once.
        assert.equal((await readFile(log,'utf8')).match(/^approval /gmu)?.length,2);
    } finally {
        if (app.orchestrator.active.has(run.id)) {
            app.orchestrator.control(owner.user,run.id,'cancel');
            await app.orchestrator.idle(run.id);
        }
    }
});
