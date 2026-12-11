import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import type { InferenceRequest, InferenceResult } from '../src/adapters/types.ts';
import { id, now } from '../src/util.ts';
import { publicToolResearchQuery } from '../src/shared/web-research.ts';
import { publicDocumentTransport } from '../src/public-web-fetch.ts';

const answer=(text:string, name?:string,args?:Record<string,unknown>,callId='call'):InferenceResult=>({text,toolCalls:name?[{id:callId,name,arguments:JSON.stringify(args)}]:[],
    usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
    metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}});

async function fixture(t:test.TestContext, complete:(request:InferenceRequest)=>Promise<InferenceResult>) {
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-web-actions-'));
    const searches:string[]=[], calls:InferenceRequest[]=[];
    const app=new Application({directory:root,staticDir:root,config:{...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[{id:'http',label:'HTTP',kind:'openai-compatible',tag:'local',baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat',label:'Chat',contextWindow:32000,capabilities:['chat','tools']}]}]},
        complete:async request=>{calls.push(request);return complete(request);},
        webSearch:async query=>{searches.push(query);return {query,provider:'GitHub',observedAt:now(),sources:[{
            url:'https://github.com/example/'+(query.includes('first')?'first':'second'),title:query,excerpt:'Observed '+query}]};}});
    t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
    const owner=app.store.createUser('Operator','admin');app.catalog.seed(owner.user);
    const route=app.catalog.models(owner.user)[0]!;
    const project=app.store.put<Project>('project',{id:id('prj'),ownerId:owner.user.id,memberIds:[],name:'Conversation',description:'',routes:{primary:route.id},verifyRecipeIds:[],createdAt:now(),updatedAt:now()});
    const chat=app.store.put<Conversation>('conversation',{id:id('conv'),ownerId:owner.user.id,projectId:project.id,title:'Conversation',messages:[],createdAt:now(),updatedAt:now()});
    const port=await app.listen();
    const send=async(text='Aiutami a ragionare sulla prossima attività.',options:Record<string,unknown>={})=>{
        const reply=await fetch('http://127.0.0.1:'+port+'/api/conversations/'+chat.id+'/messages',{method:'POST',headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},
            body:JSON.stringify({text,mode:'chat',routeId:route.id,routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false},...options})});
        const admitted=await reply.json() as {id:string};assert.equal(reply.status,202,JSON.stringify(admitted));
        await app.orchestrator.idle(admitted.id);return app.store.require<Run>('run',admitted.id);
    };
    return {app,route,calls,searches,send};
}

test('a composite turn searches through the common registry and reopens its first immutable receipt after a second search',async t=>{
    const requests:string[]=[];
    t.mock.method(globalThis,'fetch',new Proxy(globalThis.fetch,{apply:async(target,self,args)=>{
        const url=String(args[0]);
        if(url.startsWith('https://api.github.com/')) {
            requests.push(url);
            assert.equal(url,'https://api.github.com/repos/example/first/readme');
            return Response.json({encoding:'base64',content:Buffer.from('# Proof\nexact first source').toString('base64')});
        }
        return Reflect.apply(target,self,args);
    }}));
    t.mock.method(publicDocumentTransport,'fetch',async(input,signal,options)=>({response:await fetch(input,{redirect:'error',signal,headers:{Accept:options?.accept??'text/html'}}),url:String(input)}));
    const f=await fixture(t,async request=>{
        const results=request.messages.filter(item=>item.role==='tool').map(item=>JSON.parse(item.content));
        if(!results.length)return answer('','search_web',{query:'first public reference'},'search-1');
        if(results.length===1)return answer('','search_web',{query:'second public reference'},'search-2');
        if(results.length===2)return answer('','open_web_source',{source:1,evidenceId:results[0].evidenceId},'open-first');
        assert.match(results[2].excerpt,/exact first source/);return answer('Read the first observed source.');
    });
    const run=await f.send();
    assert.equal(run.status,'succeeded',run.error);
    assert.deepEqual(f.searches,['first public reference','second public reference']);
    assert.equal(requests.length,1);
    assert.ok(f.calls.every(call=>call.connection.id===f.calls[0].connection.id && call.model.id==='chat'));
    const evidence=f.app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.title==='search_web');
    assert.equal(evidence.length,2);
    const first=evidence.find(item=>(item.details?.webResearch as {query:string}).query==='first public reference')!;
    assert.equal((first.details?.webResearch as {sources:{url:string}[]}).sources[0].url,'https://github.com/example/first');
    assert.equal(run.webResearch?.sources[0].url,'https://github.com/example/second');
    const read=f.app.store.all<Evidence>('evidence').find(item=>item.runId===run.id && item.title==='open_web_source');
    assert.equal(read?.details?.searchEvidenceId,first.id);
    assert.equal((read?.details?.action as {routeId:string}).routeId,f.route.id);
});

test('the common registry respects an explicit no-web instruction without silently searching',async t=>{
    const f=await fixture(t,async request=>{
        assert.ok(!request.tools?.some(tool=>tool.name==='search_web'));
        return answer('Offline response.');
    });
    const run=await f.send('Ragioniamo senza usare internet.');
    assert.equal(run.status,'succeeded',run.error);assert.deepEqual(f.searches,[]);
});

test('the explicit API web-search opt-out removes the same capability',async t=>{
    const f=await fixture(t,async request=>{
        assert.ok(!request.tools?.some(tool=>tool.name==='search_web'));
        return answer('Offline response.');
    });
    const run=await f.send('Aiutami a ragionare sulla prossima attività.',{webSearch:false});
    assert.equal(run.status,'succeeded',run.error);assert.deepEqual(f.searches,[]);
    assert.equal(run.spec?.webSearchDisabled,true);
});

test('public search never receives private paths or credentials from a model proposal',async t=>{
    const f=await fixture(t,async request=>request.messages.some(item=>item.role==='tool')
        ? answer('The private query was not sent.') : answer('','search_web',{query:'/home/operator/private/customer.txt'},'private-search'));
    const run=await f.send();
    assert.equal(run.status,'succeeded',run.error);assert.deepEqual(f.searches,[]);
    const proof=f.app.store.all<Evidence>('evidence').find(item=>item.runId===run.id && item.title==='search_web');
    assert.equal(proof?.ok,false);assert.match(proof?.output??'',/WEB_SEARCH_PRIVATE_QUERY/);
    for(const text of ['password=hidden','token: hidden','authorization=hidden','sk-abcdefghijklmnop','user@example.com','my workspace source','https://user:pass@example.com/'])
        assert.equal(publicToolResearchQuery(text),undefined,text);
    assert.equal(publicToolResearchQuery('Node.js HTTP request documentation'),'Node.js HTTP request documentation');
});

test('search retries have a durable per-turn limit and retain the rejected action',async t=>{
    const f=await fixture(t,async request=>{
        const count=request.messages.filter(item=>item.role==='tool').length;
        return count<4 ? answer('','search_web',{query:'public topic '+count},'search-'+count) : answer('Search limit reached with three real observations.');
    });
    const run=await f.send();
    assert.equal(run.status,'succeeded',run.error);assert.equal(f.searches.length,3);
    const evidence=f.app.store.all<Evidence>('evidence').filter(item=>item.runId===run.id && item.title==='search_web');
    assert.equal(evidence.length,4);assert.equal(evidence.filter(item=>item.ok).length,3);assert.match(evidence.find(item=>!item.ok)?.output??'',/WEB_SEARCH_LIMIT/);
});
