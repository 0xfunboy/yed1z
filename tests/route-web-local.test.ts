import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import { id, now } from '../src/util.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';

test('a selected local model binds numbered public sources to the current turn', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-local-web-'));
    t.after(() => rm(root,{recursive:true,force:true}));
    const inputs: {model:string;parallel_tool_calls?:boolean;tools?:{function:{name:string;parameters:{anyOf?:unknown;required?:string[];properties:{source?:{enum:number[]}}}}}[];messages:{role:string;content:string;tool_call_id?:string}[]}[] = [];
    const marker = 'public-readme-proof-4317';
    const readme = 'https://api.github.com/repos/example/public-repo/readme';
    const repository = 'https://github.com/example/public-repo';
    const readmeCalls: string[] = [];
    let invalid = false, foreignRequests = 0;
    const model = createServer(async (req,res) => {
        if (req.url !== '/v1/chat/completions') { foreignRequests++; res.writeHead(404).end(); return; }
        let body = '';
        for await (const chunk of req) body += chunk;
        const request: typeof inputs[number] = JSON.parse(body);
        inputs.push(request);
        const evidence = request.messages.findLast(message => message.role === 'tool');
        const requestSource = !evidence && request.tools?.some(tool => tool.function.name === 'open_web_source' && tool.function.parameters.properties.source?.enum.includes(1));
        const message = requestSource ? {role:'assistant',content:null,tool_calls:[{id:'call_read_source',type:'function',
            function:{name:'open_web_source',arguments:JSON.stringify({source:invalid ? 2 : 1})}}]} :
            {role:'assistant',content:evidence?.content.includes(marker) ? 'Read '+marker : 'Hello'};
        res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
            choices:[{message,finish_reason:requestSource ? 'tool_calls' : 'stop'}],usage:{prompt_tokens:100,completion_tokens:10}
        }));
    });
    await new Promise<void>(resolve => model.listen(0,'127.0.0.1',resolve));
    t.after(() => new Promise<void>(resolve => model.close(() => resolve())));
    const address = model.address();
    assert.ok(address && typeof address !== 'string');
    const modelUrl = 'http://127.0.0.1:'+address.port;
    const originalFetch = globalThis.fetch;
    t.mock.method(globalThis,'fetch',(input: RequestInfo|URL,init?:RequestInit) => {
        const href = input instanceof Request ? input.url : String(input);
        if (href !== readme) return originalFetch(input,init);
        readmeCalls.push(href);
        assert.equal(new Headers(init?.headers).get('authorization'),null);
        return Promise.resolve(Response.json({encoding:'base64',content:Buffer.from('# Readme\n'+marker).toString('base64')}));
    });
    t.mock.method(publicDocumentTransport,'fetch',async(input,signal,options)=>({response:await fetch(input,{redirect:'error',signal,headers:{Accept:options?.accept??'text/html'}}),url:String(input)}));
    const searches: string[] = [];
    const app = new Application({directory:root,staticDir:root,config:{...defaultConfig(),port:0,telemetryIntervalMs:300_000,
        targets:[],providers:[{id:'local-reader',label:'Local',kind:'openai-compatible',baseUrl:modelUrl+'/v1',tag:'cluster',
            nodeIds:[],resourceGroupIds:[],enabled:true,models:[{model:'reader',label:'Reader',contextWindow:32000,capabilities:['chat','tools']}]}]},
        webSearch:async query => {
            searches.push(query);
            return {provider:'GitHub',observedAt:now(),query,sources:[{url:repository,title:'Public repo',excerpt:'Repository metadata'},
                {url:modelUrl+'/foreign',title:'Unopenable reference',excerpt:'Search result only'}]};
        }});
    t.after(() => app.close());
    const alice = app.store.createUser('Alice','admin');
    app.catalog.seed(alice.user);
    const route = app.catalog.models(alice.user).find(item => item.model === 'reader')!;
    const project = app.store.put<Project>('project',{id:id('prj'),ownerId:alice.user.id,memberIds:[],name:'Local research',description:'',
        routes:{primary:route.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const thread = app.store.put<Conversation>('conversation',{id:id('conv'),ownerId:alice.user.id,projectId:project.id,title:'Research',
        messages:[],createdAt:now(),updatedAt:now()});
    const origin = 'http://127.0.0.1:'+await app.listen();
    const headers = {Authorization:'Bearer '+alice.token,'Content-Type':'application/json'};
    async function send(text:string) {
        const response = await fetch(origin+'/api/conversations/'+thread.id+'/messages',{method:'POST',headers,body:JSON.stringify({text,routeId:route.id})});
        const data = await response.json() as {id:string};
        assert.equal(response.status,202,JSON.stringify(data));
        await app.orchestrator.idle(data.id);
        return app.store.require<Run>('run',data.id);
    }

    const first = await send('Cerca su GitHub public-repo');
    assert.equal(first.status,'succeeded',first.error);
    assert.equal(first.budget.callsUsed,2);
    assert.deepEqual(inputs.map(request => request.model),['reader','reader']);
    assert.deepEqual(inputs[0].tools?.map(tool=>tool.function.name),['search_web','open_web_source']);
    const sourceTool=inputs[0].tools.find(tool=>tool.function.name==='open_web_source')!;
    assert.equal(inputs[0].parallel_tool_calls,false);
    assert.deepEqual(sourceTool.function.parameters.required,['source']);
    assert.equal(sourceTool.function.parameters.anyOf,undefined);
    assert.deepEqual(sourceTool.function.parameters.properties.source?.enum,[1]);
    assert.deepEqual(inputs[1].tools?.find(tool=>tool.function.name==='open_web_source')?.function.parameters.required,['url']);
    const toolOutput = JSON.parse(inputs[1].messages.find(message=>message.tool_call_id==='call_read_source')!.content);
    assert.equal(toolOutput.source,1);
    assert.equal(toolOutput.url,repository+'#readme');
    assert.match(toolOutput.excerpt,new RegExp(marker));
    const action = first.tasks[0].actions?.find(item=>item.title.startsWith('open_web_source'));
    assert.ok(action?.evidenceId);
    const events = app.store.replay(alice.user.id).filter(event => event.runId === first.id && event.type.startsWith('tool.'));
    assert.deepEqual(events.map(event=>event.type),['tool.started','tool.completed']);
    assert.equal(events.at(-1)?.data?.evidenceId,action.evidenceId);
    const proof = await fetch(origin+'/api/evidence/'+action.evidenceId,{headers});
    assert.equal(proof.status,200);
    assert.match((await proof.json() as Evidence).output,new RegExp(marker));
    const answer = app.store.require<Conversation>('conversation',thread.id).messages.at(-1)!;
    assert.equal(answer.text,'Read '+marker);
    assert.match(answer.webResearch!.sources[0].excerpt,new RegExp(marker));
    assert.equal(answer.webResearch!.sources[0].url,repository+'#readme');
    assert.deepEqual(readmeCalls,[readme]);

    const unrelated = await send('Salutami.');
    assert.equal(unrelated.status,'succeeded',unrelated.error);
    assert.deepEqual(inputs[2].tools?.map(tool=>tool.function.name),['search_web','open_web_source']);
    assert.equal(searches.length,1);
    invalid = true;
    const denied = await send('Cerca su GitHub public-repo');
    // A rejected source was never opened. This is a known failure, with no pending side effect.
    assert.equal(denied.status,'failed',denied.error);
    assert.match(denied.error??'',/ricevuta di lettura riuscita/);
    assert.ok(denied.tasks[0].actions?.some(action=>action.status==='failed'));
    assert.ok(app.store.all<Evidence>('evidence').some(proof=>proof.runId===denied.id && !proof.ok && proof.details?.actionRejected));
    const next = await send('Salutami ancora.');
    assert.equal(next.status,'succeeded',next.error);
    assert.equal(foreignRequests,0);
    assert.deepEqual(readmeCalls,[readme]);
});

test('a local chat streams mixed web and file calls, then receives the paired results with the selected effort', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'yed1z-local-web-and-file-'));
    t.after(() => rm(root, {recursive:true, force:true}));
    const workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    await writeFile(path.join(workspace, 'app.md'), 'Private local observation');
    const url = 'https://example.org/reference';
    const queries: string[] = [];
    t.mock.method(publicDocumentTransport,'fetch',async input => {
        assert.equal(String(input), url);
        return {url,response:new Response('Observed public page.',{headers:{'Content-Type':'text/plain'}})};
    });
    const requests: { model: string; reasoning_effort: string; messages: {role:string;content:string;tool_call_id?:string}[] }[] = [];
    const model = createServer(async (req,res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        requests.push(JSON.parse(body));
        res.writeHead(200,{'Content-Type':'text/event-stream'});
        const emit = (delta: object, finish_reason: string | null = null) =>
            res.write('data: ' + JSON.stringify({choices:[{index:0,delta,finish_reason}]}) + '\n\n');
        if (requests.length === 1) {
            emit({tool_calls:[
                {index:0,id:'local',type:'function',function:{name:'read_file',arguments:'{"path":'}},
                {index:1,id:'web',type:'function',function:{name:'open_web_source',arguments:{source:1}}},
            ]});
            emit({tool_calls:[{index:0,function:{arguments:'"app.md"}'}}]},'tool_calls');
        } else emit({content:'Comparison complete.'},'stop');
        res.end('data: [DONE]\n\n');
    });
    await new Promise<void>(resolve => model.listen(0,'127.0.0.1',resolve));
    t.after(() => new Promise<void>(resolve => model.close(() => resolve())));
    const address = model.address();
    assert.ok(address && typeof address !== 'string');
    const app = new Application({directory:path.join(root,'state'),staticDir:root,config:{...defaultConfig(),port:0,
        targets:[{kind:'local',id:'local-workspace',nodeId:'strix01',workspaceRoot:workspace,commands:[]}],
        providers:[{id:'local-reader',label:'Local',kind:'openai-compatible',baseUrl:'http://127.0.0.1:'+address.port+'/v1',tag:'cluster',
            nodeIds:[],resourceGroupIds:[],enabled:true,models:[{model:'reader',label:'Reader',contextWindow:32000,
                capabilities:['chat','tools'],supportedReasoningEfforts:['low','high'],reasoningEffortFormat:'chat-completions'}]}]},
        webSearch:async query => {
            queries.push(query);
            return {provider:'Documentation',observedAt:now(),query,sources:[{url,title:'Reference',excerpt:'Public index'}]};
        }});
    t.after(() => app.close());
    const owner = app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const route = app.catalog.models(owner.user)[0]!;
    const project = app.store.put<Project>('project',{id:id('prj'),ownerId:owner.user.id,memberIds:[],name:'Local',description:'',
        targetId:'local-workspace',workspace:'.',routes:{primary:route.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const thread = app.store.put<Conversation>('conversation',{id:id('conv'),ownerId:owner.user.id,projectId:project.id,title:'Compare',
        messages:[],createdAt:now(),updatedAt:now()});
    // A saved objective must not displace a later correction when the first
    // request and its tool continuation each need to repack a long history.
    const addTurn = (index:number, text:string, reply:string) => {
        const runId = 'prior-'+index;
        thread.messages.push({id:'u-'+index,role:'user',text,runId,createdAt:now()},
            {id:'a-'+index,role:'assistant',text:reply,runId,createdAt:now()});
    };
    for(let i=0;i<80;i++) addTurn(i, 'Compare module '+i+' '+ 'metadata '.repeat(112), 'Report '.repeat(500));
    app.store.put('conversation',thread);
    app.store.saveConversationCheckpoint(owner.user,thread.id,{objective:'Compare the draft release.'});
    addTurn(80,'Correction: compare the stable release only.', 'Draft list '.repeat(400));
    addTurn(81,'Keep the comparison brief.','Understood.');
    app.store.put('conversation',thread);
    const response = await fetch('http://127.0.0.1:'+await app.listen()+'/api/conversations/'+thread.id+'/messages',{
        method:'POST',headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},
        body:JSON.stringify({text:'Cerca sul web OpenTelemetry e poi leggi app.md nella cartella.', mode:'chat',routeId:route.id,reasoningEffort:'high'})
    });
    const data = await response.json();
    assert.equal(response.status,202,JSON.stringify(data));
    await app.orchestrator.idle(data.id);
    const run = app.store.require<Run>('run',data.id);
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(queries,['OpenTelemetry']);
    assert.deepEqual(requests.map(request => [request.model,request.reasoning_effort]),[['reader','high'],['reader','high']]);
    for (const {messages} of requests) {
        const objective = messages.findIndex(row => row.content?.includes('Compare the draft release.'));
        const update = messages.findIndex(row => row.content?.includes('compare the stable release only.'));
        assert.ok(objective >= 0 && update > objective);
    }
    assert.ok(run.tasks[0].context!.coverage!.omittedMessages > 0);
    const results = requests[1].messages.filter(message => message.role === 'tool');
    assert.deepEqual(results.map(message => message.tool_call_id),['local','web']);
    assert.match(results[0].content,/Private local observation/);
    assert.match(results[1].content,/Observed public page/);
    assert.equal(app.store.require<Conversation>('conversation',thread.id).messages.at(-1)?.text,'Comparison complete.');
});
