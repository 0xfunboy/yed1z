import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig, loadConfig, type Config } from '../src/config.ts';
import type { Approval, Run } from '../src/contracts.ts';
import { codexWorkspaceReply, workspaceProposalSchema, workspaceTextReply } from '../src/orchestration/text-workspace-tools.ts';
import { parseReview } from '../src/orchestration/structured-output.ts';
import { validateActionArguments } from '../src/action-validation.ts';
import { CHAT_ANSWER_STYLE } from '../src/orchestration/policy.ts';

async function eventually(predicate:()=>boolean) {
    const until=Date.now()+5000;
    while(!predicate()){assert.ok(Date.now()<until,'Expected state did not appear.');await new Promise(resolve=>setTimeout(resolve,5));}
}

for(const [streaming,grouped] of [[false,false],[true,false],[true,true]]) test(`configured JSON proposals preserve exact whitespace, CRLF and Unicode through ${streaming?'SSE':'JSON'}${grouped?' batch':''}, approval and disk`,async t=>{
    const readUpdate='Leggo il file di riferimento.';
    const expected='  leading space\r\nUnicode 東京 🧪\n\n';
    const publicUpdate='Preparo il file di prova per verificare la codifica e i ritorni a capo.\nIl contenuto include caratteri Unicode e spazi significativi. Confronterò i byte registrati con quelli attesi per controllare che il passaggio dal modello al file preservi anche questi dettagli.';
    assert.ok(publicUpdate.length>240);
    const calls:Record<string,any>[]=[];
    const engine=createServer(async(req,res)=>{
        if(req.url==='/v1/models') {
            res.writeHead(200,{'content-type':'application/json'});
            res.end(JSON.stringify({data:[{id:'byte-model',capabilities:['chat','tools'],context_window:32768}]}));return;
        }
        let raw='';for await(const chunk of req)raw+=chunk;
        const request=JSON.parse(raw);calls.push(request);
        if(request.tools?.length){
            assert.equal(request.response_format,undefined,'The public inference API retains its native client tool protocol.');
            res.writeHead(200,{'content-type':'application/json'});
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content:null,tool_calls:[{id:'public-native',type:'function',function:{name:'caller_tool',arguments:'{}'}}]},finish_reason:'tool_calls'}]}));return;
        }
        assert.equal(request.model,'byte-model');
        assert.equal(request.response_format?.type,'json_schema');
        assert.equal(request.response_format?.json_schema?.strict,true);
        const schema=request.response_format.json_schema.schema;
        const observed=request.messages.some((message:{content:string})=>message.content.includes('"workspaceResult"'));
        const write={tool:'write_file',arguments:{path:'exact.txt',content:expected},publicUpdate};
        const value=observed ? {answer:'File verificato.'} : grouped ? {batch:[
            {tool:write.tool,arguments_json:JSON.stringify(write.arguments),publicUpdate},
            {tool:'read_file',arguments_json:JSON.stringify({path:'reference.txt'}),publicUpdate:readUpdate},
        ]} : write;
        validateActionArguments({name:'structured-response',parameters:schema},value);
        const content=JSON.stringify(value);
        if(!streaming){
            res.writeHead(200,{'content-type':'application/json'});
            res.end(JSON.stringify({choices:[{message:{role:'assistant',content},finish_reason:'stop'}],usage:{prompt_tokens:40,completion_tokens:30}}));return;
        }
        res.writeHead(200,{'content-type':'text/event-stream'});
        for(let i=0;i<content.length;i++) res.write('data: '+JSON.stringify({choices:[{index:0,delta:{content:content[i]},finish_reason:null}]})+'\n\n');
        res.write('data: '+JSON.stringify({choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:40,completion_tokens:30}})+'\n\n');
        res.end('data: [DONE]\n\n');
    });
    engine.listen(0,'127.0.0.1');await once(engine,'listening');
    t.after(async()=>{engine.closeAllConnections();await new Promise<void>(resolve=>engine.close(()=>resolve()));});
    const address=engine.address();assert.ok(address&&typeof address!=='string');
    const root=await mkdtemp(path.join(os.tmpdir(),'harness-transport-')),workspace=path.join(root,'workspace');await mkdir(workspace);
    if (grouped) await writeFile(path.join(workspace,'reference.txt'),'Reference text.');
    const config:Config={...defaultConfig(),port:0,telemetryIntervalMs:300000,providers:[{id:'qualified-provider',label:'Qualified fixture',kind:'openai-compatible',
        baseUrl:'http://127.0.0.1:'+address.port+'/v1',enabled:true,nodeIds:[],resourceGroupIds:[],models:[{model:'byte-model',label:'Bytes',
            contextWindow:32768,capabilities:['chat','tools'],harnessToolTransport:'json-proposals'}]}],
        targets:[{id:'transport-server',kind:'local',nodeId:'strix01',workspaceRoot:workspace,commands:[]}]};
    const app=new Application({directory:path.join(root,'state'),config});
    t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
    const owner=app.store.createUser('Transport operator','admin');app.catalog.seed(owner.user);
    const original=app.catalog.models(owner.user)[0];
    assert.equal(original.harnessToolTransport,'json-proposals');
    assert.ok(original.capabilities.includes('tools'),'The coordinator transport does not demote task eligibility.');
    await app.catalog.discover(owner.user,original.accountId,AbortSignal.timeout(3000));
    const route=app.catalog.models(owner.user).find(model=>model.id===original.id)!;
    assert.equal(route.harnessToolTransport,'json-proposals','Discovery cannot erase the configured transport.');
    assert.ok((route.effectiveCapabilities??route.capabilities).includes('tools'));
    const port=await app.listen();
    const api=async(endpoint:string,body:unknown)=>{
        const response=await fetch('http://127.0.0.1:'+port+endpoint,{method:'POST',headers:{authorization:'Bearer '+owner.token,'content-type':'application/json'},body:JSON.stringify(body)});
        return {status:response.status,data:await response.json()};
    };
    const opened=await api('/api/workbench/servers/configured%3Atransport-server/conversations',{routeId:route.id,visibility:'private'});
    assert.equal(opened.status,201,JSON.stringify(opened.data));
    const started=await api('/api/conversations/'+opened.data.conversation.id+'/messages',{text:'Crea il file exact.txt nel workspace con i byte richiesti.',mode:'chat',routeId:route.id});
    assert.equal(started.status,202,JSON.stringify(started.data));
    const pending=()=>app.store.all<Approval>('approval').find(item=>item.runId===started.data.id&&item.status==='pending');
    await eventually(()=>!!pending()||app.store.require<Run>('run',started.data.id).status==='failed');
    assert.ok(pending(),app.store.require<Run>('run',started.data.id).error);
    assert.equal(app.store.require<Run>('run',started.data.id).tasks[0].actions?.[0].publicUpdate,publicUpdate);
    for (const paragraph of publicUpdate.split('\n')) assert.ok(!JSON.stringify(pending()).includes(paragraph));
    assert.ok(pending()!.detail.endsWith('+++ After\n'+expected));
    await assert.rejects(readFile(path.join(workspace,'exact.txt')),{code:'ENOENT'});
    assert.equal((await api('/api/approvals/'+pending()!.id,{approved:true})).status,200);
    await app.orchestrator.idle(started.data.id);
    const run=app.store.require<Run>('run',started.data.id);
    assert.equal(run.status,'succeeded',run.error);
    const saved=app.store.require<import('../src/contracts.ts').Conversation>('conversation',opened.data.conversation.id).messages.at(-1)!;
    assert.equal(saved.actions?.[0].publicUpdate, publicUpdate);
    if (grouped) {
        assert.deepEqual(saved.actions?.map(action=>action.publicUpdate),[publicUpdate,readUpdate]);
        assert.equal(JSON.stringify(calls).includes(readUpdate),false);
        const receipts=calls[1].messages.filter((message:{content:string})=>message.content.includes('"workspaceResult"'));
        assert.equal(receipts.length,2);
    }
    assert.equal(saved.text,'File verificato.');
    for (const paragraph of publicUpdate.split('\n'))
        assert.ok(!JSON.stringify(calls).includes(paragraph),'Public descriptions stay out of subsequent model prompts.');
    assert.deepEqual(await readFile(path.join(workspace,'exact.txt')),Buffer.from(expected));
    assert.equal(run.tasks[0].routeId,route.id);
    assert.equal(run.budget.callsUsed,2);
    const proof=app.store.require<{details:{action:{transport:string;accountId:string}}}>('evidence',run.tasks[0].evidenceIds[0]);
    assert.equal(proof.details.action.transport,'json-proposals');
    assert.equal(proof.details.action.accountId,route.accountId);
    assert.equal(calls.length,2);
    for (const call of calls) assert.ok(call.messages[0].content.includes(CHAT_ANSWER_STYLE));
    const publicResponse=await api('/v1/chat/completions',{model:route.id,messages:[{role:'user',content:'Use the supplied client tool.'}],
        tools:[{type:'function',function:{name:'caller_tool',parameters:{type:'object',properties:{}}}}]});
    assert.equal(publicResponse.status,200,JSON.stringify(publicResponse.data));
    assert.equal(publicResponse.data.choices[0].message.tool_calls[0].function.name,'caller_tool');
    assert.equal(calls.length,3);
    assert.deepEqual(calls[2].messages,[{role:'user',content:'Use the supplied client tool.'}]);
});

test('configured JSON transport validates its endpoint and retains only coordinator-owned route projection',async t=>{
    const root=await mkdtemp(path.join(os.tmpdir(),'harness-transport-config-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const file=path.join(root,'config.json');
    const base=defaultConfig();base.providers=[{id:'fixture',label:'Fixture',kind:'openai-compatible',baseUrl:'http://127.0.0.1:1/v1',enabled:true,nodeIds:[],resourceGroupIds:[],
        models:[{model:'arbitrary-model-identity',label:'Any model',harnessToolTransport:'json-proposals'}]}];
    await writeFile(file,JSON.stringify(base));
    assert.equal(loadConfig(file).providers[0].models?.[0].harnessToolTransport,'json-proposals');
    for(const override of [{kind:'ollama'}, {models:[{model:'arbitrary-model-identity',label:'Any model',harnessToolTransport:'infer-from-name'}]}]){
        await writeFile(file,JSON.stringify({...base,providers:[{...base.providers[0],...override}]}));
        assert.throws(()=>loadConfig(file),{code:'CONFIG'});
    }
});

test('the generated reviewer schema admits reads and the existing review object but rejects workspace writes',()=>{
    const tools=[{name:'read_file',description:'Read',parameters:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false}}];
    const parameters=workspaceProposalSchema(tools,true),definition={name:'review-response',parameters};
    for(const value of [{tool:'read_file',arguments:{path:'file.txt'}},{approved:true,issues:[],summary:'Verified.',methodCandidate:null}]){
        validateActionArguments(definition,value);
        assert.equal(workspaceTextReply(JSON.stringify(value),tools,true).malformed,false);
    }
    assert.throws(()=>validateActionArguments(definition,{tool:'write_file',arguments:{path:'file.txt',content:'forbidden'}}));
    assert.throws(()=>validateActionArguments(definition,{answer:'Approved.'}));
});

test('review transports preserve notes and contradictory decisions for domain repair without turning them into actions',()=>{
    const tools=[{name:'read_file',parameters:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false}}];
    const definition={name:'review-response',parameters:workspaceProposalSchema(tools,true)};
    const note='The digest is supplied by the coordinator read receipt.';
    for(const value of [
        {approved:true,issues:[],notes:[note],summary:'Verified.'},
        {approved:false,issues:['File differs.'],notes:[note],summary:'Blocked.'},
        {approved:true,issues:[note],summary:'Contradictory.'}
    ]){
        const conflict=value.approved&&value.issues.length>0;
        if(conflict)assert.throws(()=>validateActionArguments(definition,value));
        else validateActionArguments(definition,value);
        const raw=JSON.stringify(value),codex=codexWorkspaceReply(JSON.stringify({response:{review_json:raw}}),tools,true);
        assert.equal(codex,raw);
        for(const serialized of [raw,codex!]){
            const reply=workspaceTextReply(serialized,tools,true);
            assert.equal(reply.malformed,false);assert.deepEqual(reply.calls,[]);assert.deepEqual(JSON.parse(reply.text),value);
            if(conflict)assert.throws(()=>parseReview(reply.text),{code:'REVIEW_DECISION_CONFLICT'});
            else assert.equal(parseReview(reply.text).approved,value.approved);
        }
    }
});
