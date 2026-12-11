import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceTextReply } from '../src/orchestration/text-workspace-tools.ts';
import type { ToolDefinition } from '../src/adapters/types.ts';

const tools:ToolDefinition[]=[{name:'read_file',description:'Read verified source',parameters:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false}}];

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
