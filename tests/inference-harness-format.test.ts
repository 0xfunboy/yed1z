import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { harnessFormat } from '../src/server/harness-format.ts';
import { consultAgentsTool } from '../src/orchestration/consult-agents.ts';
import { Application } from '../src/server.ts';
import { defaultConfig, type Config } from '../src/config.ts';
import { toolDefinitions } from '../src/execution/index.ts';
import { workspaceProposalSchema } from '../src/orchestration/text-workspace-tools.ts';
import { webSourceTool, searchWebTool } from '../src/orchestration/route-web-research.ts';
import { validateActionArguments } from '../src/action-validation.ts';

test('chat API bridges bounded YED1Z proposals only to a qualified pinned endpoint',async t=>{
    const calls:Record<string,any>[]=[];
    const proposal={tool:'read_file',arguments:{path:'report.txt',startLine:2},publicUpdate:'Leggo il rapporto.'};
    const engine=createServer(async(req,res)=>{
        let body=''; for await (const chunk of req) body+=chunk;
        calls.push(JSON.parse(body));
        res.writeHead(200,{'content-type':'application/json'});
        res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(proposal)},finish_reason:'stop'}]}));
    });
    await new Promise<void>(resolve=>engine.listen(0,'127.0.0.1',resolve));
    t.after(()=>{engine.closeAllConnections();engine.close();});
    const address=engine.address();assert.ok(address && typeof address!=='string');
    const config:Config={...defaultConfig(),port:0,providers:[{id:'engine',label:'Fixture',kind:'openai-compatible',
        baseUrl:'http://127.0.0.1:'+address.port+'/v1',enabled:true,nodeIds:[],resourceGroupIds:[],models:[
            {model:'qualified',label:'Qualified',contextWindow:8192,capabilities:['chat'],harnessToolTransport:'json-proposals'},
            {model:'plain',label:'Other',contextWindow:8192,capabilities:['chat']},
        ]}]};
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-json-'));
    const app=new Application({directory:root,config});
    t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
    const owner=app.store.createUser('Operator','admin');app.catalog.seed(owner.user);
    const port=await app.listen();
    const tools=toolDefinitions({id:'files',nodeId:'test',kind:'local',workspaceRoot:'.',commands:[],commandSandbox:'linux-bwrap-v1'},false,true,false,false,true);
    const page=webSourceTool('ev_1',[{evidenceId:'ev_1',provider:'Documentation',observedAt:'2026-01-01',sources:[{url:'https://docs.example.org/',title:'Doc',excerpt:'Text'}]}]);
    const schema=workspaceProposalSchema([...tools,searchWebTool,...page],false);
    const post=async(shape:unknown,extra:object={})=>fetch('http://127.0.0.1:'+port+'/v1/chat/completions',{
        method:'POST',headers:{authorization:'Bearer '+owner.token,'content-type':'application/json'},
        body:JSON.stringify({model:'qualified',messages:[{role:'user',content:'Read report.txt'}],max_tokens:512,
            response_format:{type:'json_schema',json_schema:{name:'yed1z_harness_action',strict:true,schema:shape}},...extra})});
    const response=await post(schema), result=await response.json();
    assert.equal(response.status,200,JSON.stringify(result));
    assert.deepEqual(calls[0].response_format.json_schema.schema,schema);
    assert.equal(calls[0].tools,undefined);
    assert.deepEqual(validateActionArguments({name:'proposal',parameters:schema},JSON.parse(result.choices[0].message.content)),proposal);
    for(const bad of [{...schema,$ref:'https://example.org/'},{...schema,pattern:'x'}, {type:'object',anyOf:Array(80).fill({})},
        {...schema,description:'x'.repeat(32768)}]) assert.equal((await post(bad)).status,400);
    for (const extra of [{model:'plain'},{routing:{strategy:'auto'}},{tools:[{type:'function',function:{name:'native'}}]}])
        assert.equal((await post(schema,extra)).status,400);
    const oversized=await post(schema,{max_tokens:8100});
    assert.equal((await oversized.json()).code,'CONTEXT');
    assert.equal(calls.length,1);
});

test('pinned harness accepts the original and compact group formats, never a modified grammar',()=>{
    const format=(schema:unknown)=>({type:'json_schema',json_schema:{name:'yed1z_harness_action',strict:true,schema}});
    for (const includeBatch of [true,false]) {
        const schema=workspaceProposalSchema([consultAgentsTool,searchWebTool],false,includeBatch);
        assert.deepEqual(harnessFormat(format(schema)),schema);
        if (!includeBatch) continue;
        const branches=schema.anyOf as Array<{properties:{batch:{maxItems:number;items:{properties:{tool:{enum:string[]}}}}}}>;
        const group=branches.at(-2)!.properties.batch;
        group.maxItems=33;
        assert.throws(()=>harnessFormat(format(schema)),{code:'HARNESS_FORMAT'});
        group.maxItems=32;
        group.items.properties.tool.enum.push('unoffered');
        assert.throws(()=>harnessFormat(format(schema)),{code:'HARNESS_FORMAT'});
    }
});
