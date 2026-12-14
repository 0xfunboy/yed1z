import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceTextReply } from '../src/orchestration/text-workspace-tools.ts';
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
