import test from 'node:test';
import assert from 'node:assert/strict';
import { validateActionArguments } from '../src/action-validation.ts';
import { codexWorkspaceReply, prepareWorkspaceText, workspaceTextReply } from '../src/orchestration/text-workspace-tools.ts';
import type { ToolDefinition } from '../src/adapters/types.ts';

const tools:ToolDefinition[]=[{name:'read_file',description:'Read verified source',parameters:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false}}];

test('public action updates stay outside tool arguments and never relax proposal decoding',()=>{
    const call={tool:'read_file',arguments:{path:'main.ts'}};
    const decode=(publicUpdate:unknown)=>workspaceTextReply(JSON.stringify({...call,publicUpdate}),tools,false,true);
    const reply=decode('Controllo il punto di ingresso per capire dove collegare il menu.');
    assert.ok(reply.publicUpdate?.startsWith('Controllo'));
    assert.equal(reply.text,'');
    assert.deepEqual(JSON.parse(reply.calls[0].arguments),call.arguments);
    for (const bad of ['<think>private</think>', 'a'.repeat(2049),'Bearer SECRET','password=secret','x\n## Title','', 'Verifico.\nBearer SECRET','test\n'.repeat(9)]) {
        const clean=decode(bad);
        assert.equal(clean.publicUpdate,undefined);
        assert.equal(clean.calls.length,1);
    }
    for(const invalid of [{...call,publicUpdate:{}},{...call,publicUpdate:'Check',other:true},{publicUpdate:'Check'},{answer:'done',publicUpdate:'Check'}]){
        const blocked=workspaceTextReply(JSON.stringify(invalid),tools,false,true);
        assert.ok(blocked.malformed);assert.deepEqual(blocked.calls,[]);
    }
    assert.ok(workspaceTextReply(JSON.stringify({...call,publicUpdate:'Check'}),tools,true).malformed);
});

test('ordinary final prose, code and JSON data remain output with zero actions in chat',()=>{
    for (const text of ['A normal answer.','[1,2,3]','"a JSON string"','true','null','42','{"value":"data"}',
        '{ console.log("ordinary code"); }','```javascript\n{ console.log("ordinary code"); }\n```']) {
        const reply=workspaceTextReply(text,tools,false,true);
        assert.equal(reply.malformed,false,text);assert.equal(reply.text,text);assert.deepEqual(reply.calls,[]);
    }
});

test('negotiated proposals retain their structure while printed or incomplete actions never execute',()=>{
    const proposal=workspaceTextReply('{"tool":"read_file","arguments":{"path":"file.txt"}}',tools,false,true);
    assert.equal(proposal.calls.length,1);assert.equal(proposal.calls[0].name,'read_file');
    for(const text of ['{"tool":"read_file","arguments":','{"name":"read_file","arguments":','{"arguments":{},"tool":',
        '<tool_call><function=read_file><parameter=path>file.txt</parameter></function></tool_call>',
        '<function=read_file>file.txt','[{"tool":"read_file","arguments":{"path":"file.txt"}}]']) {
        const reply=workspaceTextReply(text,tools,false,true);
        assert.equal(reply.malformed,true,text);assert.deepEqual(reply.calls,[]);
    }
});

test('review and mission protocol remain strict even when chat compatibility is enabled',()=>{
    for(const text of ['Approved.','true','["looks correct"]']) {
        assert.equal(workspaceTextReply(text,tools,true,true).malformed,true);
        assert.equal(workspaceTextReply(text,tools,false,false).malformed,true);
    }
    assert.equal(workspaceTextReply('{"approved":true,"issues":[],"summary":"Verified."}',tools,true,true).malformed,false);
});

test('progress prose followed by a serialized action is neither an answer nor executable',()=>{
    const call='{"tool":"read_file","arguments":{"path":"file.txt"},"publicUpdate":"Verifico il file."}';
    const mixed=workspaceTextReply('Apro il file.\n\n'+call,tools,false,true);
    assert.ok(mixed.malformed);
    assert.deepEqual(mixed.calls,[]);
    const code='Esempio\n```json\n'+call+'\n```';
    assert.equal(workspaceTextReply(code,tools,false,true).text,code);
});

const batchTools=[...tools,{name:'disk_usage',description:'Disk',parameters:{type:'object',properties:{},additionalProperties:false}}];
const first={tool:'read_file',arguments_json:JSON.stringify({path:'test "東京".txt'}),publicUpdate:'Leggo il rapporto.'};
const second={tool:'disk_usage',arguments_json:'{}',publicUpdate:'Controllo il disco.'};

test('independent JSON proposals survive each text bridge with stable receipt IDs and isolated public annotations',()=>{
    for (const kind of ['codex','claude-cli','openai-compatible','antigravity'] as const) {
        const prepared=prepareWorkspaceText({connection:{id:kind,label:kind,kind},messages:[],tools:batchTools},false,true,kind==='openai-compatible');
        assert.match(prepared.messages.at(-1)!.content,/"batch"/);
        const batch={batch:[first,{...first,publicUpdate:'Bearer SECRET'},second]};
        const wire=kind==='codex' ? {response:batch} : batch;
        const parameters=prepared.native?.outputSchema ?? prepared.outputSchema;
        if (parameters) validateActionArguments({name:'proposal',parameters},wire);
        const raw=JSON.stringify(wire);
        const decoded=kind==='codex' ? codexWorkspaceReply(raw,batchTools,false)! : raw;
        const reply=workspaceTextReply(decoded,batchTools,false,true);
        assert.equal(reply.text,'');
        assert.equal(reply.malformed,false);
        assert.deepEqual(reply.calls.map(call=>call.name),['read_file','read_file','disk_usage']);
        assert.deepEqual(reply.calls.map(call=>call.arguments),[first.arguments_json,first.arguments_json,'{}']);
        assert.equal(new Set(reply.calls.map(call=>call.id)).size,3);
        assert.deepEqual(reply.calls.map(call=>reply.publicUpdates?.get(call.id)),[first.publicUpdate,undefined,second.publicUpdate]);
    }
});

test('one malformed, unoffered or incomplete batch member rejects all proposals without exposing their content',()=>{
    const valid={batch:[first,second]};
    for (const item of [{...second,tool:'unknown'},{...second,arguments_json:'[]'},{...second,arguments_json:'{'},{...second,arguments_json:'{"extra":1}'},
        {...second,publicUpdate:1},{...second,extra:true},{...second,arguments:{}},{...second,arguments_json:'"{}"'}]) {
        const value={batch:[first,item]};
        const reply=workspaceTextReply(JSON.stringify(value),batchTools,false,true);
        assert.equal(reply.malformed,true);
        assert.deepEqual(reply.calls,[]);
        assert.equal(reply.text,'');
        assert.equal(codexWorkspaceReply(JSON.stringify({response:value}),batchTools,false),undefined);
    }
    const raw=JSON.stringify(valid);
    for (const invalid of ['Progress\n'+raw,raw.slice(0,-1),JSON.stringify({batch:[first]}),
        JSON.stringify({batch:Array(33).fill(first)}),JSON.stringify({...valid,answer:'OK'})]) {
        const rejected=workspaceTextReply(invalid,batchTools,false,true);
        assert.equal(rejected.malformed,true);
        assert.deepEqual(rejected.calls,[]);
    }
    assert.ok(workspaceTextReply(raw,batchTools,true).malformed);
    assert.ok(workspaceTextReply(raw,batchTools,{kind:'plan',maxTasks:1,roles:[]}).malformed);
    assert.ok(workspaceTextReply(raw,[],false).malformed);
});
