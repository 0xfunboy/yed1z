import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Message } from '../src/adapters/types.ts';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import { changeFullAccess } from '../src/full-access.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { Application } from '../src/server.ts';
import { inventoryContract, modelInventory } from '../src/orchestration/model-inventory.ts';
import { now } from '../src/util.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

for (const json of [false,true]) test('A coordinator checks named remote weights without switching chat or transferring contents via '+
    (json?'JSON proposals':'native tools'), {timeout:45_000}, async t=>{
    const {root,target,log}=await sshAssetHost(t,['huggingface.co']);
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-inspect-model-'));
    const serverPath=path.join(directory,'local');
    const modelRoot=path.join(root,'MODELS');
    const file='Family/Quant/part-00001-of-00005.gguf';
    const bytes=Buffer.from('GGUF\x00\xffprivate-binary-payload','latin1');
    const sha256=createHash('sha256').update(bytes).digest('hex');
    await mkdir(serverPath,{recursive:true});
    await mkdir(path.dirname(path.join(modelRoot,file)),{recursive:true});
    await writeFile(path.join(modelRoot,file),bytes);
    await writeFile(path.join(modelRoot,'.hidden'),'hidden-data');
    await writeFile(path.join(modelRoot,file+'.part'),bytes.subarray(0,4));
    const sequence=[
        {tool:'model_inventory',arguments:{server:'fixture',path:'Family/Quant'}},
        {tool:'model_inventory',arguments:{server:'fixture',mode:'verify',path:file,sha256}}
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
    app.config.targets.push(target,{kind:'local',id:'coordinator',nodeId:'strix02',workspaceRoot:serverPath,commands:[]});
    assert.equal(inventoryContract(app.workbench,owner.user),undefined);
    await app.workbench.verify(owner.user,'configured:'+target.id);
    assert.equal(inventoryContract(app.workbench,owner.user)?.name,'model_inventory');
    assert.doesNotMatch(JSON.stringify(inventoryContract(app.workbench,owner.user)),/fixture|MODELS/);
    const ungranted=app.store.createUser('Other operator','operator');
    assert.equal(inventoryContract(app.workbench,ungranted.user),undefined);
    async function post<T>(endpoint:string,body:unknown,status:number):Promise<T> {
        const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:'POST',
            headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
        const data=await response.json();
        assert.equal(response.status,status,JSON.stringify(data));
        return data as T;
    }
    const {conversation}=await post<{conversation:Conversation}>('workbench/servers/configured%3Acoordinator/conversations',
        {routeId,serverPath},201);
    const project=app.store.require<Project>('project',conversation.projectId);
    assert.equal(project.workspace,'.');
    const grant=json ? changeFullAccess(app.workbench,owner.user,conversation.id,false,{
        expectedWorkspace:conversationDestination(project,conversation),durationMinutes:'always',confirm:true
    }).response.grant : undefined;
    const run=await post<Run>('conversations/'+conversation.id+'/messages',{
        text:json?'Ho scaricato i pesi di DeepSeek su fixture. Verifica la compatibilità riutilizzando i pesi già scaricati se possibile.'
            :'Controlla i pesi di DeepSeek su fixture.',
        mode:'chat',permissions:{write:true,commands:json},routeId,fullAccessGrantId:grant?.id,
        webSearch:false,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
    },202);
    await app.orchestrator.idle(run.id);
    const finished=app.store.require<Run>('run',run.id);
    assert.equal(finished.status,'succeeded',JSON.stringify({error:finished.error,actions:finished.tasks[0].actions}));

    assert.match(registry,/model_inventory/);
    const receipts=app.store.all<Evidence>('evidence').filter(e=>e.runId===run.id && e.kind==='tool');
    assert.equal(receipts.length,3,JSON.stringify(receipts.map(r=>[r.title,r.ok,r.output])));
    const [initial,listing,verification]=finished.tasks[0].actions!.map(a=>receipts.find(r=>r.id===a.evidenceId)!);
    assert.equal(initial.details?.requestedBy,'coordinator');
    assert.equal(listing.details?.requestedBy,'model');
    assert.match(initial.output,/Family/);
    assert.doesNotMatch(initial.output,/hidden/);
    assert.deepEqual(JSON.parse(listing.output).entries.map((item:{bytes:number})=>item.bytes),[bytes.length,4]);
    assert.match(listing.output,/part-00001-of-00005.gguf/);
    assert.match(verification.output,new RegExp(sha256));
    assert.ok(receipts.every(r=>r.ok && r.title==='model_inventory'));
    assert.match(JSON.stringify(prompts[0]),/Family/);
    assert.match(JSON.stringify(prompts.at(-1)),new RegExp(sha256));
    assert.doesNotMatch(JSON.stringify(prompts),/private-binary-payload/);
    assert.equal(finished.spec?.serverId,'configured:coordinator');
    assert.equal(finished.spec?.serverDirectory?.path,serverPath);
    assert.equal(finished.spec?.serverScope,undefined);
    assert.equal(!!finished.fullAccess,json);
    assert.equal(finished.infrastructurePrivate,true);
    assert.equal(finished.operations?.length ?? 0,0);
    assert.equal(app.store.all<Approval>('approval').length,0);
    const chat=app.store.require<Conversation>('conversation',conversation.id);
    const inventory=modelInventory(app.workbench,finished,chat);
    assert.ok(inventory);
    inventory.restore(verification.details?.inventoryBinding);
    inventory.recheck();
    const before=await readFile(log,'utf8');
    for (const args of [
        {server:'fixture',path:'../private'},
        {server:'fixture',path:'/etc'},
        {server:'fixture',path:'Family/.secret'},
        {server:'fixture',mode:'command'},
        {server:'fixture',mode:'verify',path:file,sha256:'bad digest'},
        {server:'fixture',mode:'verify',path:file,cursor:'bad cursor'},
        {server:'unknown'},
        {server:'fixture',command:'example'}
    ]) await assert.rejects(inventory.read(args,AbortSignal.timeout(1000),()=>{}));
    assert.equal(await readFile(log,'utf8'),before);
    const question=chat.messages.find(message=>message.id===finished.sourceMessageId)!;
    question.text='Verifica i pesi su fixture.example.com';
    assert.equal(modelInventory(app.workbench,finished,chat),undefined);
    question.text='Verifica i pesi su fixture';
    const followup={...question,id:'followup',text:'Come procede?'};
    chat.messages.push(followup);
    const next=modelInventory(app.workbench,{...finished,sourceMessageId:followup.id},chat);
    assert.ok(next);
    assert.deepEqual(next.initial(),[]);
    const server=app.workbench.list(owner.user,false).servers.find(s=>s.targetId===target.id)!;
    app.workbench.archive(owner.user,server.id,server.version);
    assert.equal(modelInventory(app.workbench,finished,chat),undefined);
    assert.equal(inventoryContract(app.workbench,owner.user),undefined);
    assert.throws(inventory.recheck,/autorizzato/);
    await assert.rejects(next.read({server:'fixture'},AbortSignal.timeout(1000),()=>{}),/autorizzato/);
});
