import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Account, Approval, Conversation, Evidence, MediaModel, ModelRoute, Project, Provider, Run } from '../src/contracts.ts';
import type { WorkerPayload } from '../src/media/worker.ts';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { InferenceRequest, InferenceResult } from '../src/adapters/types.ts';
import { executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import type { EditorJob, EditorMount } from '../src/editor-workspace-protocol.ts';
import { hash, id, now } from '../src/util.ts';
import { classifyRequest } from '../src/shared/intent.ts';
import { codexWorkspaceReply, prepareWorkspaceText } from '../src/orchestration/text-workspace-tools.ts';
import { chatModelAnswer, chatModelDirectory, chatModelPrompt, modelListTool } from '../src/orchestration/chat-models.ts';
import { hardware } from '../src/studio/inventory.ts';
import { mediaTools } from '../src/orchestration/chat-media.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

const image: MediaModel = {
    id:'paint',name:'Paint Fixture',types:['image.generate','image.texture'],node:'test',busy:false,queue:0,
    source:'private-model-repo',revision:'fixture-revision',code_commit:'fixture-commit',license:'test',vram_mb:1024
};
const edit: MediaModel = {...image,id:'retouch',name:'Edit Fixture',types:['image.edit']};
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const generator = {type:'image.generate',prompt:'A watercolor sky',seed:42};
const toolCall = (callId:string,args:Record<string,unknown>)=>({id:callId,name:'generate_asset',arguments:JSON.stringify(args)});
const answer = (text:string,...toolCalls:InferenceResult['toolCalls']): InferenceResult => ({
    text,toolCalls,usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
    metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}
});
const prompt = (request:InferenceRequest) => request.messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');

async function fixture(t:test.TestContext, complete:(request:InferenceRequest,round:number)=>InferenceResult, json=false, tag:'cloud'|'local'='local') {
    const directory = await mkdtemp(path.join(tmpdir(),'yed1z-chat-media-'));
    const calls:InferenceRequest[]=[], jobs:WorkerPayload[]=[];
    const models=[image,edit];
    const app = new Application({directory,staticDir:directory,media:{registry:()=>models,
        worker:async (payload,signal)=>{
            signal.throwIfAborted();
            jobs.push(payload);
            return {outputs:[{name:'sky.png',base64:png}],metrics:{peak_vram_mb:42},host:{gpu:'fixture',driver:'fixture',cuda:null}};
        }},config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[{id:'http-only-private',label:'Private Provider Label',kind:'openai-compatible',tag,
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:json ? ['chat'] : ['chat','tools'],
                ...(json && {harnessToolTransport:'json-proposals' as const})}]}]},
        complete:async request=>{calls.push(request);return complete(request,calls.length);}});
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const owner=app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const route=app.catalog.models(owner.user)[0]!;
    const project=app.store.put<Project>('project',{id:id('prj'),ownerId:owner.user.id,memberIds:[],name:'Conversation',description:'',routes:{primary:route.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const chat=app.store.put<Conversation>('conversation',{id:id('conv'),ownerId:owner.user.id,projectId:project.id,title:'Conversation',messages:[],createdAt:now(),updatedAt:now()});
    const port=await app.listen();
    async function send(text:string,options:Record<string,unknown>={},status=202,conversationId=chat.id) {
        const response=await fetch('http://127.0.0.1:'+port+'/api/conversations/'+conversationId+'/messages',{method:'POST',
            headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},
            body:JSON.stringify({text,mode:'auto',routeId:route.id,webSearch:false,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false},...options})});
        const data=await response.json() as {id:string};
        assert.equal(response.status,status,JSON.stringify(data));
        if (status!==202) return;
        await app.orchestrator.idle(data.id);
        return app.store.require<Run>('run',data.id);
    }
    return {app,owner,route,project,chat,models,calls,jobs,send,port};
}

test('HTTP chat keeps the language model and dispatches duplicate native generation proposals once, with a durable receipt',async t=>{
    const f=await fixture(t,(_,round)=>round===1 ? answer('Progress: Preparo un acquerello.',toolCall('first',generator))
        : round===2 ? answer('',toolCall('second',{...generator,modelId:image.id})) : answer('Acquerello pronto.'));
    const run=(await f.send('Genera un’immagine di un cielo ad acquerello.',{mediaModelId:image.id}))!;
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.mode,'chat');
    assert.equal(run.spec?.mediaModelId,image.id);
    assert.equal(run.delivery?.status,'verified');
    assert.equal(run.routeId,f.route.id);
    assert.equal(run.operations?.length ?? 0,0);
    assert.equal(f.jobs.length,1);
    assert.equal(f.jobs[0].modelId,image.id);
    const [job]=f.app.media!.list(f.owner.user,f.chat.id);
    assert.equal(job.runId,run.id);
    assert.equal(f.app.media!.file(f.owner.user,job.job_id,'sky.png').bytes.toString('base64'),png);
    assert.equal(f.jobs[0].seed,42);
    assert.equal(f.calls.length,3);
    assert.ok(f.calls.every(request=>request.model.id==='chat-fixture'));
    assert.match(prompt(f.calls[0]),/Paint Fixture/);
    assert.match(prompt(f.calls[0]),/User-selected generator/);
    assert.ok(f.calls[1].messages.find(message=>message.role==='tool')!.content.includes(job.job_id));
    assert.match(f.calls[2].messages.findLast(message=>message.role==='tool')!.content,/notRepeated/);
    const actions=run.tasks[0].actions!;
    assert.equal(actions.length,1);
    assert.equal(actions[0].status,'succeeded');
    assert.match(actions[0].invocation!,/modelId="paint"/);
    assert.doesNotMatch(actions[0].invocation!,/watercolor/);
    assert.equal(f.app.store.require<Evidence>('evidence',actions[0].evidenceId!).details?.mediaJobId,job.job_id);
    const chat=f.app.store.require<Conversation>('conversation',f.chat.id);
    assert.equal(chat.routeId,f.route.id);
    assert.equal(chat.messages.at(-1)?.text,'Acquerello pronto.');
    assert.equal(job.actionId,actions[0].id);
    // Previous releases stored the deterministic key but no action ID.
    const entry=f.app.store.require<{id:string;job:typeof job}>('media-job',job.job_id);
    delete entry.job.actionId;
    f.app.store.put('media-job',entry);
    assert.equal(f.app.media!.list(f.owner.user,f.chat.id)[0].actionId,actions[0].id);
    assert.equal(f.app.media!.get(f.owner.user,job.job_id).actionId,undefined);
});

test('a text claim about a generated image gets one reminder to obtain the real receipt',async t=>{
    const f=await fixture(t,(_,round)=>round===1 ? answer('Ecco l’immagine generata.')
        : round===2 ? answer('',toolCall('new',generator)) : answer('Cielo disponibile.'));
    const run=(await f.send('Genera un’immagine di un cielo.'))!;
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.calls.length,3);
    assert.match(prompt(f.calls[1]),/No image receipt/);
    assert.equal(f.jobs.length,1);
    assert.equal(f.app.store.require<Conversation>('conversation',f.chat.id).messages.at(-1)?.text,'Cielo disponibile.');
});

test('clarifications, refusals and explanations survive a direct image request without retries',async t=>{
    const answers=['Quale soggetto preferisci?', 'Non ho generato l’immagine.', 'Per ottenere una somiglianza serve una foto.'];
    const f=await fixture(t,(_,round)=>answer(answers[round-1]));
    for (const response of answers) {
        const run=(await f.send('Genera un’immagine del personaggio.'))!;
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(f.app.store.require<Conversation>('conversation',f.chat.id).messages.at(-1)?.text,response);
    }
    assert.equal(f.calls.length,answers.length);
    assert.equal(f.jobs.length,0);
});

test('JSON proposals can edit a selected attachment without transmitting pixels to a text-only route',async t=>{
    let attachmentId='';
    const f=await fixture(t,(_,round)=>answer(JSON.stringify(round===1
        ? {tool:'generate_asset',arguments:{type:'image.edit',attachmentId,prompt:'Red sky',params:{steps:3}}}
        : {answer:'Immagine modificata.'})),true);
    const binary=Buffer.from(png,'base64');
    attachmentId=f.app.knowledge.addBinaryArtifact(f.owner.user,f.project.id,'input.png',{bytes:binary,mime:'image/png'},
        {attachmentScope:'chat',conversationId:f.chat.id}).id;
    const run=(await f.send('Modifica questa immagine con un cielo rosso.',{mediaModelId:edit.id,attachmentIds:[attachmentId]}))!;
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.jobs.length,1);
    assert.equal(f.jobs[0].modelId,edit.id);
    assert.equal(f.jobs[0].inputs[0].base64,png);
    assert.equal(f.jobs[0].params.steps,3);
    assert.ok(f.calls.every(call=>!JSON.stringify(call.messages).includes(binary.toString('base64'))));
    assert.match(prompt(f.calls[0]),/generate_asset/);
    assert.ok(JSON.stringify(f.calls[1].messages).includes(f.app.media!.list(f.owner.user,f.chat.id)[0].job_id));
    const proof=f.app.store.require<Evidence>('evidence',run.tasks[0].actions![0].evidenceId!);
    assert.equal((proof.details?.action as {transport:string}).transport,'json-proposals');
});

test('the adapter and built-in inventory refresh scoped catalog facts without leaking account or route records',async t=>{
    const f=await fixture(t,()=>answer('Richiesta informativa.'));
    const account=f.app.store.require<Account>('account',f.route.accountId);
    const hidden=f.app.store.put<Account>('account',{...account,id:'foreign-account',shared:false,ownerId:f.app.store.createUser('Another','operator').user.id});
    const add=(name:string,overrides:Partial<ModelRoute>={})=>f.app.store.put<ModelRoute>('model',
        {...f.route,id:'route-'+name,model:name,label:'Sensitive label',...overrides});
    add('archived-model',{archived:true});
    add('missing-model',{discoveryStatus:'missing'});
    add('disabled-model',{enabled:false});
    add('foreign-model',{accountId:hidden.id});
    add('camera',{capabilities:['chat','vision']});
    const initial=(await f.send('Come si scelgono i modelli?',{mediaModelId:image.id}))!;
    assert.equal(initial.status,'succeeded',initial.error);
    assert.equal(f.jobs.length,0);
    add('new-model');
    f.models.push({...image,id:'movie',name:'Video Fixture',types:['video.generate']});
    f.models.push({...image,id:'sprite-extrude',name:'Sprite 3D',types:['mesh.from_image'],procedural:true,
        description:'Transparent PNG to a 2.5D silhouette'});
    const next=(await f.send('Riassumi le capacità correnti.'))!;
    assert.equal(next.status,'succeeded',next.error);
    assert.equal(next.spec?.mediaModelId,undefined);
    assert.doesNotMatch(prompt(f.calls[0]),/new-model|Video Fixture|video.generate/);
    assert.match(prompt(f.calls[1]),/new-model/);
    assert.match(prompt(f.calls[1]),/Video Fixture/);
    assert.match(prompt(f.calls[1]),/video.generate/);
    assert.match(prompt(f.calls[1]),/Transparent PNG to a 2.5D silhouette/);
    for(const request of f.calls) {
        const content=prompt(request);
        assert.match(content,/camera/);
        assert.match(content,/vision/);
        for(const value of ['archived-model','missing-model','disabled-model','foreign-model',account.id,hidden.id,
            '127.0.0.1','Sensitive label','Private Provider Label',f.route.id,'route-camera','private-model-repo'])
            assert.ok(!content.includes(value),value);
    }
    const service=(await f.send('Quali modelli sono disponibili?'))!;
    assert.equal(service.status,'succeeded',service.error);
    const visible=f.app.store.require<Conversation>('conversation',f.chat.id).messages.at(-1)!.text;
    assert.match(visible,/Video Fixture/);
    assert.match(visible,/new-model/);
    assert.doesNotMatch(visible,/foreign-model|archived-model|disabled-model/);
    assert.equal(f.calls.length,2);
});

test('invalid batches and revoked generator grants never start private work',async t=>{
    const f=await fixture(t,(_,round)=>{
        if (round===1) return answer('',toolCall('valid',generator),toolCall('invalid',{...generator,type:'image.edit',modelId:'paint'}));
        f.models.length=0;
        return answer('',toolCall('revoked',generator));
    });
    await f.send('Testiamo le autorizzazioni.',{mediaModelId:'unknown'},409);
    const run=(await f.send('Genera una immagine di una tazza.',{mediaModelId:image.id}))!;
    assert.notEqual(run.status,'succeeded');
    assert.equal(f.jobs.length,0);
    assert.ok(run.tasks[0].actions?.some(action=>action.status==='failed'));
});

test('Codex structured bridge negotiates generation without accepting tool names in ordinary prose',()=>{
    const tools=mediaTools([image],image.id,[]);
    assert.doesNotMatch(JSON.stringify(tools),/savePath/);
    const prepared=prepareWorkspaceText({connection:{id:'fixture',kind:'codex',label:'Fixture'},tools,messages:[]},false);
    assert.match(prepared.native!.systemInstructions!,/generate_asset/);
    const raw=JSON.stringify({response:{tool:'generate_asset',arguments_json:JSON.stringify(generator)}});
    assert.deepEqual(JSON.parse(codexWorkspaceReply(raw,tools,false)!),{tool:'generate_asset',arguments:generator});
    assert.equal(codexWorkspaceReply(raw,[],false),undefined);
    assert.equal(codexWorkspaceReply('Please run '+raw,tools,false),undefined);
});

test('private assets and workspace deliverables stay separate in Auto',()=>{
    for (const text of ['Genera un’immagine di montagna','Crea una texture di pietra','Create a 3D model from this image','Genera una immagine del logo di esempio'])
        assert.ok(classifyRequest(text,{media:true}).mediaRequest,text);
    for (const text of ['Crea il file image.png','Genera un’immagine e salva nella cartella richiesta','Create a script to generate an image','Create an image in the workspace'])
        assert.equal(classifyRequest(text,{media:true}).mode,'mission',text);
    const video='Genera un video di una palla e salvalo in game/assets/intro.mp4 per il progetto.';
    const workspace={media:true,workspaceTools:true};
    assert.equal(classifyRequest(video,workspace).mode,'chat');
    assert.equal(classifyRequest(video,workspace).mediaRequest,undefined);
    assert.equal(classifyRequest(video,{...workspace,mode:'mission'}).mode,'mission');
    assert.equal(classifyRequest('Crea un video player nel progetto',workspace).mode,'mission');
    assert.equal(classifyRequest('Crea un’immagine',{mode:'mission',media:true}).mode,'mission');
    assert.equal(classifyRequest('Come generare immagini?',{media:true}).mediaRequest,undefined);
    assert.equal(classifyRequest('Crea un tramonto in montagna',{media:image.types}).mediaRequest,'image.generate');
    assert.equal(classifyRequest('Crea un esempio di logo',{media:image.types}).mediaRequest,undefined);
    assert.equal(classifyRequest('Crea un programma per immagini',{media:image.types}).mode,'mission');
});

test('large catalogs have bounded model context and a fresh authorized page for overflow',async t=>{
    const f=await fixture(t,(request,round)=>{
        if (round>1) return answer('Catalogo consultato.');
        const catalog=request.messages.find(m=>m.role==='system'&&m.content.startsWith('YED1Z authorized model catalog'))!.content;
        const {nextOffset}=JSON.parse(catalog.split('\n').find(line=>line.startsWith('{"models":'))!);
        f.app.store.put('model',{...f.route,model:'zz-available-later',id:'later'});
        return answer('',{id:'list',name:'list_models',arguments:JSON.stringify({offset:nextOffset})});
    });
    for (let i=0;i<60;i++) f.app.store.put('model',{...f.route,model:'fixture-text-'+i,id:'route-catalog-'+i});
    const run=(await f.send('Che motori sono collegati?'))!;
    assert.equal(run.status,'succeeded',run.error);
    const catalog=f.calls[0].messages.find(m=>m.content.startsWith('YED1Z authorized model catalog'))!.content;
    assert.ok(Buffer.byteLength(catalog)<5800);
    assert.match(catalog,/nextOffset/);
    const index=JSON.parse(catalog.split('\n').find(line=>line.startsWith('{"models":'))!).inferenceIndex;
    const names=index.flatMap((group:{names:string[]})=>group.names);
    for(let i=0;i<60;i++)assert.ok(names.includes('fixture-text-'+i));
    assert.doesNotMatch(catalog,/available-later|route-catalog-/);
    const page=f.calls[1].messages.find(m=>m.role==='tool')!.content;
    assert.match(page,/available-later/);
    assert.doesNotMatch(page,/route-catalog-/);
    assert.equal(f.jobs.length,0);
});

test('Windows workspace and Linux inference retain the actual installation and generator names under catalog pressure',async t=>{
    const f=await fixture(t,()=>answer('OK'));
    const provider=f.app.store.require<Provider>('provider',f.route.providerId);
    f.app.store.put<Provider>('provider',{...provider,inferenceHostNodeIds:['accelerator'],inferenceDevice:'gpu',
        resourceGroupIds:['strix01-memory','strix02-memory']});
    const second=f.app.store.put<ModelRoute>('model',{...f.route,id:'private-second',nodeIds:['strix02']});
    f.app.store.put<ModelRoute>('model',{...f.route,id:'private-extra',model:'new-local-model'});
    for(let i=0;i<11;i++) f.models.push({...image,id:'image-'+i,name:'Artist '+i,node:'EVO02',description:'Original artwork '.repeat(9)});
    const directory=chatModelDirectory(f.app.catalog,f.owner.user,false);
    assert.deepEqual(directory.activePlacement(f.route),{nodes:['Accelerator-GPU'],device:'gpu'});
    assert.deepEqual(directory.activePlacement(second),{nodes:['02-COMPUTE'],device:'gpu'});
    assert.equal(directory.needsPaging(3000),true);
    const catalog=chatModelPrompt(directory,second,[modelListTool],3000);
    assert.match(catalog,/Windows/);
    assert.match(catalog,/Linux/);
    assert.doesNotMatch(catalog,/private-second|private-extra|01-COMPUTE|127\.0\.0/);
    const line=catalog.split('\n').find(line=>line.startsWith('{"models":'))!;
    assert.ok(Buffer.byteLength(line)<=3000);
    const data=JSON.parse(line);
    assert.deepEqual(data.activeInference,{nodes:['02-COMPUTE'],device:'gpu'});
    assert.equal(data.inferenceIndex.length,2);
    assert.match(JSON.stringify(data.inferenceIndex),/new-local-model/);
    assert.deepEqual(data.models.map((m:{modelId:string})=>m.modelId),directory.media.map(m=>m.modelId));
    assert.deepEqual(directory.page(data.nextOffset).models,directory.inference);
    assert.deepEqual(data.tools,['list_models']);
    assert.ok(data.mcp.some((m:{name:string;offered:boolean})=>m.name==='studio_manifest' && !m.offered));
    const narrow=chatModelPrompt(directory,second,[modelListTool],1500);
    const partial=JSON.parse(narrow.split('\n').find(line=>line.startsWith('{"models":'))!);
    assert.ok(partial.nextOffset>0 && partial.nextOffset<directory.media.length);
    assert.match(JSON.stringify(partial.inferenceIndex),/new-local-model/);
    assert.deepEqual(directory.page(partial.nextOffset).models[0],directory.media[partial.nextOffset]);
});

test('model discovery preserves exact usable windows across compact local families, list_models and chat',async t=>{
    const f=await fixture(t,()=>answer('OK'));
    const first=f.app.store.put<ModelRoute>('model',{...f.route,model:'deepseek-v4.1-flash-1214-strixfold',contextWindow:1_048_558,maxOutputTokens:8192});
    const second=f.app.store.put<ModelRoute>('model',{...first,id:'other-installation',model:'deepseek-v4.1-flash-q2-kirei',contextWindow:1_048_576});
    for(let i=0;i<20;i++) f.models.push({...image,id:'image-'+i,name:'Artist '+i,node:'EVO02',description:'Original artwork '.repeat(9)});
    const directory=chatModelDirectory(f.app.catalog,f.owner.user,false);
    const prompt=chatModelPrompt(directory,first,[modelListTool],2400);
    const json=prompt.split('\n').find(line=>line.startsWith('{"models":'))!;
    assert.ok(Buffer.byteLength(json)<=2400);
    const data=JSON.parse(json);
    assert.equal(data.activeContext,first.contextWindow);
    for (const route of [first,second]) {
        const family=data.inferenceIndex.find((row:{names:string[]})=>row.names.includes(route.model));
        assert.equal(family.context,route.contextWindow);
        const detail=directory.inference.find(row=>row.name===route.model)!;
        assert.equal(detail.context,route.contextWindow);
        assert.equal(detail.maxOutputTokens,route.maxOutputTokens);
    }
    const answerText=chatModelAnswer(f.app.catalog,f.owner.user,false);
    assert.match(answerText,/strixfold.*1\.048\.558 token/);
    assert.match(answerText,/kirei.*1\.048\.576 token/);
});

test('inventory discards stale metric values and future GPU observations without losing configured profiles',async t=>{
    const f=await fixture(t,()=>answer('OK'));
    const gib=2**30, sample={nodeId:'accelerator',status:'online' as const,quality:'measured' as const,observedAt:now(),
        ramTotalBytes:64*gib,ramUsedBytes:gib,metricObservedAt:{ramUsedBytes:new Date(Date.now()-60000).toISOString()},
        gpuMemoryTotalBytes:16*gib,gpuMemoryUsedBytes:5*gib,details:{gpus:[{name:'Private RTX 4090 label'}]}};
    const gpu=()=>hardware(f.app.catalog,new Set(['Accelerator-GPU']))[0];
    f.app.catalog.telemetry.set('accelerator',sample);
    assert.equal(gpu().ramGiB,64);
    assert.equal(gpu().freeRamGiB,undefined);
    assert.equal(gpu().freeVramGiB,11);
    assert.equal(gpu().gpu,'RTX 4090');
    assert.equal(gpu().profileGpu,undefined);
    f.app.catalog.telemetry.set('accelerator',{...sample,observedAt:new Date(Date.now()+20000).toISOString()});
    assert.equal(gpu().status,'stale');
    assert.equal(gpu().profileGpu,'RTX 3090');
    assert.equal(gpu().gpu,undefined);
    assert.equal(gpu().ramGiB,undefined);
    assert.equal(gpu().freeVramGiB,undefined);
});

test('a follow-up reuses the actual same-chat image via inputJobId and never forwards its data to text inference',async t=>{
    let inputJobId='';
    const f=await fixture(t,(_,round)=>round===1 ? answer('',toolCall('initial',generator)) :
        round===3 ? answer('',toolCall('edit',{type:'image.edit',prompt:'Blue sky',inputJobId})) : answer('Pronto.'));
    const first=(await f.send('Genera un’immagine di un cielo.'))!;
    assert.equal(first.status,'succeeded',first.error);
    inputJobId=f.app.media!.list(f.owner.user,f.chat.id)[0].job_id;
    const second=(await f.send('Cambiane il colore in blu.',{mediaModelId:edit.id}))!;
    assert.equal(second.status,'succeeded',second.error);
    assert.ok(prompt(f.calls[2]).includes(inputJobId));
    assert.equal(f.jobs.length,2);
    assert.equal(f.jobs[1].inputs[0].base64,png);
    assert.ok(f.calls.every(call=>!JSON.stringify(call.messages).includes(png)));
});

test('changing the generator changes a queued request identity and the admitted request keeps the original choice',async t=>{
    const f=await fixture(t,(_,round)=>round===2 ? answer('',toolCall('next',generator)) : answer('Pronto.'));
    const first=(await f.send('Parliamo di colori.'))!;
    const queue={id:'queued',afterRunId:first.id};
    f.app.followups.enqueue(f.owner.user,f.chat.id,{queue,text:'Genera una immagine di alberi.',mediaModelId:image.id});
    assert.throws(()=>f.app.followups.enqueue(f.owner.user,f.chat.id,{queue,text:'Genera una immagine di alberi.',mediaModelId:edit.id}),{code:'QUEUE_DUPLICATE'});
    await new Promise(resolve=>setImmediate(resolve));
    const next=f.app.store.all<Run>('run').find(run=>run.id!==first.id)!;
    assert.equal(next.spec?.mediaModelId,image.id);
    await f.app.orchestrator.idle(next.id);
    assert.equal(f.jobs.length,1);
    assert.equal(f.jobs[0].modelId,image.id);
});

async function localAssetChat(f:Awaited<ReturnType<typeof fixture>>,workspaceRoot:string,ssh?:Awaited<ReturnType<typeof sshAssetHost>>) {
    const target=ssh?.target.id ?? 'asset-target';
    f.app.config.targets.push(ssh?.target ?? {id:target,nodeId:'strix01',kind:'local',workspaceRoot,commands:[]});
    const response=await fetch('http://127.0.0.1:'+f.port+'/api/workbench/servers/configured%3A'+target+'/conversations',{
        method:'POST',headers:{Authorization:'Bearer '+f.owner.token,'Content-Type':'application/json'},
        body:JSON.stringify({routeId:f.route.id})});
    const created=await response.json() as {conversation:Conversation};
    assert.equal(response.status,201,JSON.stringify(created));
    return created.conversation.id;
}

test('invalid project asset paths are rejected before a generation batch starts',async t=>{
    const workspaceRoot=await mkdtemp(path.join(tmpdir(),'yed1z-chat-invalid-'));
    t.after(()=>rm(workspaceRoot,{recursive:true,force:true}));
    for (const savePath of ['../sky.png','game/sky.glb']) {
        const f=await fixture(t,(_,round)=>round===1 ? answer('',toolCall('valid',generator),toolCall('bad',{...generator,savePath}))
            : answer('Scegli una destinazione valida.'));
        const chat=await localAssetChat(f,workspaceRoot);
        const run=(await f.send('Genera un’immagine e salvala in game/sky.png.',{mode:'chat',permissions:{write:true}},202,chat))!;
        assert.equal(f.jobs.length,0);
        assert.equal(run.operations?.length ?? 0,0);
        assert.ok(run.tasks[0].actions?.some(action=>action.status==='failed'));
        assert.deepEqual(await readdir(workspaceRoot),[]);
    }
});

for(const json of [false,true])test('local workspace chat exports a generated file and manifest via '+(json?'JSON proposals':'native tools'),async t=>{
    const workspaceRoot=await mkdtemp(path.join(tmpdir(),'yed1z-chat-export-'));
    t.after(()=>rm(workspaceRoot,{recursive:true,force:true}));
    const f=await fixture(t,(request,round)=>{
        const jobId=JSON.stringify(request.messages).match(/media_[a-f0-9]{64}/u)?.[0];
        if(round>2)return answer(json ? JSON.stringify({answer:'File disponibili.'}) : 'File disponibili.');
        const tool=round===1 ? 'generate_asset':'export_asset';
        const args=round===1 ? generator:{jobId,path:'game/sky.png',writeManifest:true};
        return json ? answer(JSON.stringify({tool,arguments:args})) :
            answer('',{name:tool,id:'call-'+round,arguments:JSON.stringify(args)});
    },json);
    const chat=await localAssetChat(f,workspaceRoot);
    const run=(await f.send('Genera un’immagine del cielo e salvala in game/sky.png con il manifest.',
        {mode:'chat',permissions:{write:true},mediaModelId:image.id},202,chat))!;
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.jobs.length,1);
    assert.equal(run.operations?.length,1);
    assert.equal(run.operations?.[0].kind,'write');
    assert.equal(run.operations?.[0].state,'succeeded');
    const proof=f.app.store.require<Evidence>('evidence',run.operations![0].evidenceId!);
    assert.equal(proof.title,'export_asset');
    assert.equal(run.delivery?.expected,2);
    assert.equal(run.delivery?.verified,2);
    assert.equal((proof.details?.fileChanges as unknown[]).length,2);
    assert.equal((await readFile(path.join(workspaceRoot,'game/sky.png'))).toString('base64'),png);
    assert.equal(JSON.parse(await readFile(path.join(workspaceRoot,'game/sky.png.manifest.json'),'utf8')).seed,42);
    assert.ok(f.calls.every(request=>!JSON.stringify(request.messages).includes(png)));
});

for(const method of ['native tools','JSON proposals','SSH runner'])test('project generation places the primary asset once via '+method,async t=>{
    const json=method==='JSON proposals';
    const ssh=method==='SSH runner' ? await sshAssetHost(t) : undefined;
    const workspaceRoot=ssh?.root ?? await mkdtemp(path.join(tmpdir(),'yed1z-chat-save-'));
    if(!ssh)t.after(()=>rm(workspaceRoot,{recursive:true,force:true}));
    const args={...generator,savePath:'game/assets/sky.png'};
    const f=await fixture(t,(_,round)=>{
        if(round>2)return answer(json ? JSON.stringify({answer:'File disponibile.'}):'File disponibile.');
        return json ? answer(JSON.stringify({tool:'generate_asset',arguments:args})):answer('',toolCall('paint-'+round,args));
    },json);
    const chat=await localAssetChat(f,workspaceRoot,ssh);
    const run=(await f.send('Genera un’immagine del cielo e salvala in game/assets/sky.png.',
        {mode:'auto',permissions:{write:true},mediaModelId:image.id},202,chat))!;
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(f.jobs.length,1);
    assert.doesNotMatch(JSON.stringify(f.jobs),/game\/assets|savePath/);
    assert.match(prompt(f.calls[0]),/include savePath|with savePath/);
    // A slow SSH export can still be pending in the second request. Look
    // for the original call's settled receipt, never the duplicate proposal.
    const receipt=f.calls.slice(1).flatMap(request=>request.messages).find(message=>
        (json ? message.role==='user' : message.role==='tool' && message.toolCallId==='paint-1') &&
        message.content.includes('"workspace":'));
    assert.ok(receipt,'Expected a workspace receipt for the original generation');
    assert.match(receipt.content,/"workspace":\{"ok":true/);
    assert.match(receipt.content,/game\/assets\/sky.png/);
    assert.equal(run.operations?.length,1);
    assert.equal(run.operations?.[0].state,'succeeded');
    assert.deepEqual(run.tasks[0].actions?.map(action=>action.title),['generate_asset','export_asset · game/assets/sky.png']);
    assert.equal((await readFile(path.join(workspaceRoot,args.savePath))).toString('base64'),png);
    assert.deepEqual(await readdir(workspaceRoot),ssh ? ['game','journal'] : ['game']);
    assert.deepEqual(await readdir(path.join(workspaceRoot,'game/assets')),['sky.png']);
    assert.ok(f.calls.every(request=>!JSON.stringify(request.messages).includes(png)));
});

for(const combined of [false,true])test(combined?'cloud generation with savePath waits for desktop approval and attestation':'cloud chat to desktop requires a real write approval and a second editor attestation', {timeout:10000},async t=>{
    const pc=await mkdtemp(path.join(tmpdir(),'yed1z-editor-export-'));
    t.after(()=>rm(pc,{recursive:true,force:true}));
    const f=await fixture(t,(request,round)=>{
        if(round===1)return answer('',toolCall('paint',combined?{...generator,savePath:'sky.png'}:generator));
        if(!combined && round===2){
            const jobId=JSON.stringify(request.messages).match(/media_[a-f0-9]{64}/u)?.[0];
            return answer('',{name:'export_asset',id:'save',arguments:JSON.stringify({jobId,path:'sky.png'})});
        }
        return answer('File disponibile.');
    },false,'cloud');
    const auth={key:'a'.repeat(64),session:'b'.repeat(32),assetExport:true};
    const mount:EditorMount={...await selectedDirectory(pc),platform:process.platform as EditorMount['platform'],
        host:'fixture',device:'c'.repeat(64),keyDigest:hash(auth.key)};
    const request=async <T>(endpoint:string,body?:unknown):Promise<T>=>{
        const response=await fetch('http://127.0.0.1:'+f.port+'/api/'+endpoint,{method:body?'POST':'GET',
            headers:{Authorization:'Bearer '+f.owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
        assert.ok(response.ok,endpoint+' '+response.status);
        return (endpoint.includes('/files/') ? Buffer.from(await response.arrayBuffer()) : await response.json()) as T;
    };
    const project=await request<Project>('projects',{name:'Fixture',routes:{primary:f.route.id},editorMount:mount});
    const chat=await request<Conversation>('conversations',{projectId:project.id});
    const base='editor-workspaces/'+project.id+'/';
    await request(base+'poll',{...auth,wait:false});
    const run=await request<Run>('conversations/'+chat.id+'/messages',{text:'Genera un’immagine del cielo e salvala in sky.png.',
        routeId:f.route.id,mode:'chat',webSearch:false,mediaModelId:image.id,
        editorScope:{key:auth.key,sessionId:auth.session,path:pc,directoryIdentity:mount.directoryIdentity}});
    for(const approved of [false,true]){
        const {job}=await request<{job:EditorJob}>(base+'poll',auth);
        assert.equal(job?.operation.kind,'export-asset');
        assert.equal(!!job.approvalDigest,approved);
        const value=await executeEditorJob(mount,project.id,job,AbortSignal.timeout(3000),async()=>{
            await request(base+'confirm',{...auth,jobId:job.id});
        },undefined,async op=>{
            assert.ok(approved);
            const bytes=await request<Buffer>('media/'+op.jobId+'/files/'+op.file.name);
            await request(base+'confirm',{...auth,jobId:job.id,heartbeat:true});
            return bytes;
        });
        await request(base+'complete',{...auth,jobId:job.id,value});
        if(!approved){
            let pending:Approval|undefined;
            for(let attempt=0;attempt<100 && !pending;attempt++){
                pending=f.app.store.all<Approval>('approval').find(a=>a.runId===run.id && a.status==='pending');
                if(!pending)await new Promise(resolve=>setTimeout(resolve,10));
            }
            assert.ok(pending && pending.kind==='write');
            await assert.rejects(readFile(path.join(pc,'sky.png')),{code:'ENOENT'});
            f.app.orchestrator.decide(f.owner.user,pending.id,true);
        }
    }
    await f.app.orchestrator.idle(run.id);
    const finished=f.app.store.require<Run>('run',run.id);
    assert.equal(finished.status,'succeeded',finished.error);
    assert.equal((await readFile(path.join(pc,'sky.png'))).toString('base64'),png);
    assert.ok(f.calls.every(request=>!JSON.stringify(request.messages).includes(png)));
});

test('Studio HTTP keeps a configured GPU visible without claiming residency and delivers only vetted recipes',async t=>{
    const f=await fixture(t,()=>answer('OK'));
    const provider=f.app.catalog.config.providers[0];
    provider.loadProbe={kind:'json',url:'http://127.0.0.1:1/private-probe'};
    const route={...f.route,resourceGroupIds:['cuda3090-memory']};
    f.app.store.put('model',route);
    const url='http://127.0.0.1:'+f.port+'/api/studio';
    const get=(suffix='',token=f.owner.token)=>fetch(url+suffix,{headers:{Authorization:'Bearer '+token}});
    assert.ok((await fetch(url)).status>=400);
    assert.equal((await get('',f.app.store.createUser('Viewer','viewer').token)).status,403);
    const response=await get();
    assert.equal(response.status,200);
    const body=await response.json() as {inference:{name:string;status:string;resident?:boolean}[];recipes:{id:string}[];
        mcp:string[];tools:import('../src/contracts.ts').SettingsTool[]};
    assert.deepEqual(body.tools.filter(tool=>tool.kind==='mcp').map(tool=>tool.name),body.mcp);
    assert.ok(body.tools.some(tool=>tool.name==='studio_file' && tool.kind==='studio'));
    assert.deepEqual(body.tools.find(tool=>tool.name==='generate_asset')?.required,['type','prompt']);
    assert.equal(f.calls.length,0);
    assert.equal(f.jobs.length,0);
    assert.match(JSON.stringify(body),/Accelerator-GPU/);
    assert.doesNotMatch(JSON.stringify(body),/private-probe|127\.0|private-model-repo|Private Provider|http-only-private/);
    assert.equal(body.inference[0].status,'unavailable');
    assert.equal(body.inference[0].resident,undefined);
    f.app.catalog.loadObservations.set(provider.id,{kind:'json',providerId:provider.id,source:'engine',residentModel:route.model,
        observedAt:now(),lastAttemptAt:now(),status:'available',reason:'OK',activeRequests:0,capacity:1});
    assert.match(await (await get()).text(),/"resident":true/);
    assert.equal(body.recipes.length,4);
    for(const recipe of body.recipes){
        const r=await get('/'+recipe.id+'/download');
        assert.equal(r.headers.get('content-type'),'application/zip');
        const zip=Buffer.from(await r.arrayBuffer());
        assert.ok(zip.includes('yed1z-'+recipe.id+'/studio.json'));
    }
    assert.equal((await get('/unknown/download')).status,404);
});

for (const json of [false,true]) test('Studio imports immutable starter content through normal workspace writes via '+(json?'JSON':'tools'),async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-studio-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const f=await fixture(t,(request,n)=>{
        if(n>2)return answer(json?JSON.stringify({answer:'File pronto.'}):'File pronto.');
        const tool=n===1?'studio_manifest':'studio_file';
        const args=n===1?{recipe:'puzzle'}:{recipe:'puzzle',directory:'.',file:'index.html'};
        return json?answer(JSON.stringify({tool,arguments:args})):answer('',{id:'call-'+n,name:tool,arguments:JSON.stringify(args)});
    },json);
    const chat=await localAssetChat(f,root);
    const run=(await f.send('Crea un gioco puzzle nel file index.html.',{mode:'chat',permissions:{write:true}},202,chat))!;
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.operations?.length,1,JSON.stringify(run.tasks[0].actions?.map(a=>a.title)));
    assert.equal(run.operations[0].kind,'write');
    const {blueprint}=await import('../src/studio/recipes.ts');
    assert.equal(await readFile(path.join(root,'index.html'),'utf8'),blueprint('puzzle').files['index.html']);
    assert.match(prompt(f.calls[0]),/studio_manifest/);
});

test('Studio asset index reuses private receipts without publishing prompts to other chat turns', async t=>{
    const f=await fixture(t,(_,round)=>round===1 ? answer('',toolCall('art',generator))
        : round===2 ? answer('',{id:'assets',name:'studio_assets',arguments:'{}'}) : answer('Pronto.'));
    const run=(await f.send('Genera un’immagine per un gioco RPG e controlla il registro degli asset.',{mediaModelId:image.id}))!;
    assert.equal(run.status,'succeeded',run.error);
    const record=f.calls[2].messages.find(m=>m.role==='tool' && m.toolCallId==='assets')!;
    assert.match(record.content,/review_required/);
    assert.match(record.content,new RegExp(hash(Buffer.from(png,'base64'))));
    assert.doesNotMatch(record.content,/A watercolor sky|private-model-repo|base64/);
    const other=await mkdtemp(path.join(tmpdir(),'yed1z-studio-scope-'));
    t.after(()=>rm(other,{recursive:true,force:true}));
    const second=await localAssetChat(f,other);
    assert.deepEqual(f.app.media!.list(f.owner.user,second),[]);
});

test('a narrow catalog keeps a resumable first page even when telemetry and a single entry exceed its budget',async t=>{
    const f=await fixture(t,()=>answer('OK'));
    const provider=f.app.store.require<Provider>('provider',f.route.providerId);
    f.app.store.put<Provider>('provider',{...provider,inferenceHostNodeIds:['strix01','strix02','accelerator'],inferenceDevice:'gpu'});
    f.models[0].description='Sample details '.repeat(10);
    f.models[0].name='Long name '.repeat(15);
    const directory=chatModelDirectory(f.app.catalog,f.owner.user,false);
    const tools=[modelListTool,...mediaTools(f.models,undefined,[])];
    for(const budget of [512,1024]){
        const catalog=chatModelPrompt(directory,f.route,tools,budget);
        const line=catalog.split('\n').find(value=>value.startsWith('{"models":'))!;
        assert.ok(Buffer.byteLength(line)<=budget,[budget,Buffer.byteLength(line)].join(' vs '));
        const data=JSON.parse(line);
        assert.equal(data.nextOffset,data.models.length);
        assert.deepEqual(data.activeInference.nodes,['01-COMPUTE','02-COMPUTE','Accelerator-GPU']);
        assert.deepEqual(data.tools,tools.map(t=>t.name));
        assert.deepEqual(data.mcp,[{name:'studio_manifest',offered:false}]);
        assert.deepEqual(directory.page(data.nextOffset).models,[...directory.media,...directory.inference].slice(data.models.length));
    }
    f.models.length=0;
    const one=chatModelDirectory(f.app.catalog,f.owner.user,false);
    assert.ok(one.needsPaging(512));
});

test('Studio classifies unlabelled compatible endpoints separately from confirmed cloud and local installations',async t=>{
    const f=await fixture(t,()=>answer('OK'));
    const provider=f.app.store.require<Provider>('provider',f.route.providerId);
    f.app.store.put<Provider>('provider',{...provider,tag:undefined,baseUrl:'https://example.test/v1'});
    const endpoint=chatModelDirectory(f.app.catalog,f.owner.user,false).inference[0];
    assert.equal(endpoint.origin,'endpoint');
    assert.equal(endpoint.source,provider.kind);
    assert.doesNotMatch(JSON.stringify(endpoint),/example\.test/);
    f.app.store.put<Provider>('provider',{...provider,tag:'cloud',baseUrl:'https://example.test/v1'});
    assert.equal(chatModelDirectory(f.app.catalog,f.owner.user,false).inference[0].origin,undefined);
});

test('video and mesh claims without a matching artifact never become delivered media',async t=>{
    const f=await fixture(t,()=>answer('Pronto. Ecco il file generato.'));
    f.models.push({...image,id:'movie',name:'Video Fixture',types:['video.generate']});
    f.models.push({...image,id:'mesh',name:'Mesh Fixture',types:['mesh.from_image']});
    for (const [type,goal] of [['movie','Genera un video di una sfera.'],['mesh','Genera un modello 3D di una sfera.']]) {
        const run=(await f.send(goal,{mediaModelId:type}))!;
        assert.equal(run.status,'succeeded',run.error);
        assert.equal(run.delivery?.verified,0);
        const chat=f.app.store.require<Conversation>('conversation',f.chat.id);
        assert.match(chat.messages.at(-1)!.text,/Consegna parziale/u);
        assert.doesNotMatch(chat.messages.at(-1)!.text,/Pronto/u);
    }
});
