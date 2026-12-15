import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Account, Conversation, Evidence, MediaModel, ModelRoute, Project, Run } from '../src/contracts.ts';
import type { WorkerPayload } from '../src/media/worker.ts';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { InferenceRequest, InferenceResult } from '../src/adapters/types.ts';
import { id, now } from '../src/util.ts';
import { classifyRequest } from '../src/shared/intent.ts';
import { codexWorkspaceReply, prepareWorkspaceText } from '../src/orchestration/text-workspace-tools.ts';
import { mediaTools } from '../src/orchestration/chat-media.ts';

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

async function fixture(t:test.TestContext, complete:(request:InferenceRequest,round:number)=>InferenceResult, json=false) {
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
        providers:[{id:'http-only-private',label:'Private Provider Label',kind:'openai-compatible',tag:'local',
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
    async function send(text:string,options:Record<string,unknown>={},status=202) {
        const response=await fetch('http://127.0.0.1:'+port+'/api/conversations/'+chat.id+'/messages',{method:'POST',
            headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},
            body:JSON.stringify({text,mode:'auto',routeId:route.id,webSearch:false,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false},...options})});
        const data=await response.json() as {id:string};
        assert.equal(response.status,status,JSON.stringify(data));
        if (status!==202) return;
        await app.orchestrator.idle(data.id);
        return app.store.require<Run>('run',data.id);
    }
    return {app,owner,route,project,chat,models,calls,jobs,send};
}

test('HTTP chat keeps the language model and dispatches duplicate native generation proposals once, with a durable receipt',async t=>{
    const f=await fixture(t,(_,round)=>round===1 ? answer('Progress: Preparo un acquerello.',toolCall('first',generator))
        : round===2 ? answer('',toolCall('second',{...generator,modelId:image.id})) : answer('Acquerello pronto.'));
    const run=(await f.send('Genera un’immagine di un cielo ad acquerello.',{mediaModelId:image.id}))!;
    assert.equal(run.status,'succeeded',run.error);
    assert.equal(run.mode,'chat');
    assert.equal(run.spec?.mediaModelId,image.id);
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
