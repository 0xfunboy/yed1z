import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Conversation, Evidence, Run } from '../src/contracts.ts';
import { sha256 } from '../src/execution/workspace.ts';
import { inspectStoppedDownload } from '../src/orchestration/operation-recovery.ts';
import { now } from '../src/util.ts';

for (const json of [false,true]) for (const scenario of (json?['verify','deny']:['verify','deny','429','timeout']))
test('coordinator download replaces terminal handoff · '+scenario+' via '+(json?'JSON proposals':'native tools'),
    {timeout:30_000,skip:process.platform!=='linux'},async t=>{
    const allow=scenario!=='deny';
    const interrupt=scenario==='429' || scenario==='timeout';
    let providerFailed=false,checking=false;
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-coordinator-download-'));
    const root=path.join(dir,'home'), modelRoot=path.join(root,'models');
    const folder='family/variant', file='models/'+folder+'/model.safetensors';
    const target=path.join(root,file);
    const bytes=Buffer.from('\0binary-weight-fixture\xff','latin1');
    const args={path:file,url:'https://huggingface.co/public/fixture/resolve/'+'a'.repeat(40)+'/model.safetensors',sha256:sha256(bytes)};
    await mkdir(path.dirname(target),{recursive:true});
    // A verified, pre-existing binary exercises the real approval and filesystem
    // path without contacting a model host or replacing an existing download.
    await writeFile(target,bytes);
    const before=await stat(target);
    const prompts:string[]=[];
    const handoff='Esegui questo comando sul terminale reale: `python3 fetch.py`. Poi torna in chat e confermi?';
    const answer=allow?'Pesi già presenti, SHA-256 verificato.':'Download non autorizzato. Nessuna modifica.';
    let registry='';
    const directory=path.join(dir,'state');
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,
        targets:[{id:'coordinator',nodeId:'strix01',kind:'local',commands:[],workspaceRoot:root,
            workspaceDownloadHosts:['huggingface.co'],workspaceDurableDownloads:true}],
        modelRoots:{strix01:{path:modelRoot,examples:[folder]}},
        providers:[{id:'fixture',label:'Fixture',kind:'openai-compatible',tag:json?'local':'cloud',
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:json?['chat']:['chat','tools'],
                ...(json && {harnessToolTransport:'json-proposals' as const})}]}]},
        complete:async request=>{
            if(!prompts.length) registry=JSON.stringify(json?request.messages:request.tools);
            prompts.push(JSON.stringify(request.messages));
            if(interrupt && prompts.length===3) {
                providerFailed=true;
                if(scenario==='429') throw Object.assign(new Error('Quota exhausted'),{status:429});
                throw new DOMException('Provider timeout','TimeoutError');
            }
            const step=prompts.length===2 ? {tool:'download_file',arguments:args} : undefined;
            const text=prompts.length===1 ? handoff : answer;
            const body=json?JSON.stringify(step??{answer:text}):step?'':text;
            if(body) request.onText(body);
            return {
                text:body,
                toolCalls:!json && step?[{id:'weights',name:step.tool,arguments:JSON.stringify(args)}]:[],
                usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}
            };
        }});
    t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
    const owner=app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const routeId=app.catalog.models(owner.user)[0]!.id;
    const port=await app.listen();
    async function post<T>(endpoint:string,body:unknown,status:number):Promise<T> {
        const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:'POST',
            headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
        const data=await response.json();
        assert.equal(response.status,status,JSON.stringify(data));
        return data as T;
    }
    const {conversation}=await post<{conversation:Conversation}>('workbench/servers/configured%3Acoordinator/conversations',
        {routeId,serverPath:root},201);
    const replans:string[]=[];
    const streamed:string[]=[];
    app.store.events.on('event',event=>{
        if(event.runId && event.type==='task.objective_replan') replans.push(event.runId);
        if(event.type==='message.delta' && event.data?.delta) streamed.push(event.data.delta);
    });
    const text='va bene scarica il modello, scaricalo bene con resume nella cartella models';
    const run=await post<Run>('conversations/'+conversation.id+'/messages',{
        text,mode:'chat',permissions:{write:false},routeId,webSearch:false,
        routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
    },202);
    const current=()=>app.store.require<Run>('run',run.id);
    const approvals=()=>app.store.all<Approval>('approval').filter(a=>a.runId===run.id);
    for(let i=0;i<500 && app.orchestrator.active.has(run.id) && !approvals().length;i++)await wait(20);
    assert.match(registry,/download_file/);
    assert.match(registry,/huggingface\.co/);
    assert.ok(prompts[0]!.includes(modelRoot));
    assert.match(prompts[1]??'',/OBJECTIVE STILL OPEN/);
    const first=approvals()[0];
    assert.ok(first,JSON.stringify({error:current().error,actions:current().tasks[0]?.actions,delivery:current().delivery}));
    assert.equal(first.status,'pending');
    assert.equal(first.kind,'write');
    assert.ok(first.detail.includes(args.sha256) && first.detail.includes(file));
    if(interrupt) {
        // Hold the first authorized disk check beyond the pipeline grace period,
        // without relying on the host's read speed or contacting the network.
        const check=app.orchestrator.assertWorkspaceWritable.bind(app.orchestrator);
        app.orchestrator.assertWorkspaceWritable=async project=>{
            if(!checking && current().operations?.some(op=>op.state==='running' && op.download)) {
                checking=true;
                for(let i=0;i<500 && !providerFailed;i++) await wait(10);
                await wait(50);
            }
            await check(project);
        };
    }
    app.orchestrator.decide(owner.user,first.id,allow);
    await app.orchestrator.idle(run.id);
    const finished=current();
    assert.deepEqual(replans,[run.id]);
    assert.deepEqual(approvals().map(a=>a.status),[allow?'approved':'denied']);
    assert.deepEqual(finished.operations?.map(op=>op.state),[allow?'succeeded':'denied']);
    const op=finished.operations![0]!;
    assert.equal(op.resource?.path,target);
    assert.equal(op.download?.workspace,'.');
    assert.equal(op.download?.request.url,args.url);
    const receipts=app.store.all<Evidence>('evidence').filter(e=>e.runId===run.id && e.kind==='tool');
    assert.equal(receipts.length,1);
    const receipt=receipts[0]!;
    assert.equal(receipt.title,'download_file');
    assert.equal(receipt.ok,allow);
    assert.equal(receipt.id,op.evidenceId);
    assert.equal(finished.delivery?.items[0]?.status,allow?'verified':'denied');
    if(allow) {
        assert.match(receipt.output,/già presente/);
        assert.ok(receipt.output.includes(args.sha256));
        if(interrupt) {
            assert.ok(checking && providerFailed);
            assert.equal(prompts.length,3);
            assert.ok(finished.tasks[0]?.actions?.some(a=>a.title.startsWith('download_file') && a.measuredAt));
        } else assert.equal(finished.status,'succeeded',finished.error);
    }
    const messages=app.store.require<Conversation>('conversation',conversation.id).messages;
    assert.deepEqual(messages.map(m=>m.role),['user','assistant']);
    assert.equal(messages[0]!.text,text);
    const reply=messages[1]!.text;
    if(interrupt) assert.notEqual(reply,answer);
    else if(allow) assert.equal(reply,answer);
    else assert.match(reply,/rifiutato|non autorizzato/iu);
    assert.doesNotMatch(reply+streamed.join(''),/terminale reale|torna in chat|fetch\.py/iu);
    assert.doesNotMatch(JSON.stringify(prompts),/binary-weight-fixture/);
    assert.deepEqual(await readdir(path.dirname(target)),['model.safetensors']);
    assert.deepEqual(await readFile(target),bytes);
    assert.equal((await stat(target)).ino,before.ino);
    if(!json && scenario==='verify') await t.test('coordinator download recovery after a stop checks the approved path without replaying it',async()=>{
        assert.ok(op.download?.localParentIdentity);
        const calls=prompts.length;
        const inspect=async()=>{
            // Simulate the durable snapshot between publication and the final receipt.
            const stopped=structuredClone(finished), pending=stopped.operations![0]!;
            stopped.status='interrupted';
            stopped.errorCode='EXECUTION_UNCERTAIN';
            pending.state='uncertain';
            delete pending.evidenceId;
            delete pending.finishedAt;
            app.store.put('run',stopped);
            await inspectStoppedDownload(app.orchestrator,stopped,pending,new AbortController().signal);
            assert.equal(prompts.length,calls);
            assert.deepEqual(approvals().map(a=>a.status),['approved']);
            assert.equal(current().operations?.length,1);
            return current().operations![0]!;
        };
        const valid=await inspect();
        assert.equal(valid.state,'reconciled');
        assert.equal(valid.reconciliation?.outcome,'applied');
        assert.equal((await stat(target)).ino,before.ino);
        assert.deepEqual(await readFile(target),bytes);
        await rm(target);
        const absent=await inspect();
        assert.equal(absent.state,'reconciled');
        assert.equal(absent.reconciliation?.outcome,'not_applied');
        assert.deepEqual(await readdir(path.dirname(target)),[]);
        const other=Buffer.alloc(bytes.length,1);
        await writeFile(target,other);
        const mismatch=await inspect();
        assert.equal(mismatch.state,'uncertain');
        assert.equal(mismatch.reconciliation,undefined);
        assert.deepEqual(await readFile(target),other);
    });
});
