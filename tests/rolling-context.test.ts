import assert from 'node:assert/strict';
import test from 'node:test';
import {checkpointDraft,compileContext,estimateTokens,type ContextInput} from '../src/context.ts';
import type {ChatMessage,Project} from '../src/contracts.ts';
import type {AdapterConnection,Message} from '../src/adapters/types.ts';
import {toolDefinitions} from '../src/execution/index.ts';
import {searchWebTool,webSourceTool} from '../src/orchestration/route-web-research.ts';
import {packRollingContext,packToolContext,requestTokens,toolSchemaTokens} from '../src/tool-context.ts';
import {prepareWorkspaceText,workspaceTextRequestTokens,type WorkspaceResponsePurpose} from '../src/orchestration/text-workspace-tools.ts';
import {prepareClaudePrompt} from '../src/adapters/claude-prompt.ts';
import {hash} from '../src/util.ts';

const createdAt='2026-01-01T00:00:00.000Z';
const project:Project={id:'project',name:'Synthetic workspace',description:'',ownerId:'owner',memberIds:[],routes:{},verifyRecipeIds:[],createdAt,updatedAt:createdAt};
const tools=[...toolDefinitions({id:'target',kind:'local',nodeId:'node',workspaceRoot:'/home/team',commands:[],commandSandbox:'linux-bwrap-v1'},false,true,false,false,true)
    .filter(tool=>['find_files','read_file','write_file','run_command'].includes(tool.name)),searchWebTool,...webSourceTool(undefined)];
const goal='USER OBJECTIVE:\n'+('Preserve exact files and verify the requested command, without replay. ').repeat(29)+'\nASSIGNED TASK:\n'+('Inspect current observations and cite the public page. ').repeat(26);
function initial():ContextInput {
    const history:ChatMessage[]=Array.from({length:28},(_,index)=>[
        {id:'user-'+index,role:'user' as const,runId:'past-'+index,text:('Prior bounded request '+index+' ').repeat(10),createdAt,status:'complete' as const},
        {id:'assistant-'+index,role:'assistant' as const,runId:'past-'+index,text:'Historical prose, not a current receipt. '.repeat(40),createdAt,status:'complete' as const}
    ]).flat();
    return {project,goal,history,memories:[],retrieved:[],instructions:('Coordinator authority, selected server and approval rules remain mandatory. ').repeat(28),
        provenance:{runId:'current',workspace:{kind:'server',targetId:'target',serverId:'server',path:'/home/team/workspace',machineIdentity:'machine',directoryIdentity:'directory'},sources:{},historyRuns:{}},
        contextWindow:16384,maxOutputTokens:4096,reservedToolTokens:toolSchemaTokens(tools),
        checkpoint:{...checkpointDraft(history),id:'checkpoint',ownerId:'owner',projectId:project.id,conversationId:'conversation',revision:19,createdAt}};
}
function observations():Message[] {
    const names=['find_files','read_file','write_file','run_command','search_web','open_web_source'];
    return names.flatMap((name,index):Message[]=>{
        const args=index===3?{executable:'node',args:['-e','console.log("verified 東京\\n")'],cwd:'.'}:index===5?{url:'https://example.org/documentation'}:index===4?{query:'public documentation'}:{path:'nested/base.txt',...(index===2?{content:'exact\r\n東京\n'}:{})};
        const action={runId:'run-'+'a'.repeat(32),taskId:'task-'+'b'.repeat(32),attemptId:'attempt-'+'c'.repeat(32),ownerId:'owner-'+'d'.repeat(32),routeId:'route-'+'e'.repeat(32),providerId:'provider',accountId:'account-'+'f'.repeat(32),serverId:'server',targetId:'target',workspace:'workspace',transport:'json-proposals',callId:'call-'+index,tool:name,argumentDigest:hash(JSON.stringify(args)),registryDigest:hash('registry')};
        const body=index===5?{source:1,url:'https://example.org/documentation',title:'Public documentation',excerpt:('Documentation \\\"quoted\\\" 東京. ').repeat(250).slice(0,4600),
            links:Array.from({length:24},(_,i)=>({title:'Public section '+i,url:'https://example.org/documentation/section-'+i})),readWindow:{startLine:1,endLine:100,totalLines:800,truncated:true,nextLine:101},
            document:{method:'static',contentSha256:hash('original bytes'),extractedSha256:hash('original text'),excerptSha256:hash('original excerpt'),bytes:18000},retrieval:'page'}:
            index===4?{action,provider:'Index',query:'public documentation',observedAt:createdAt,summary:'Observed public discovery. '.repeat(10),sources:[{source:1,url:'https://example.org/documentation',title:'Public page',excerpt:'Index entry. '.repeat(50)}]}:
            {action,output:index===0?JSON.stringify({rootPath:'/home/team',entries:[{path:'nested/base.txt',kind:'file'}],truncated:false,coverageVerified:true}):index===1?'Observed file line\n'.repeat(7):index===2?'File written after exact approval.':'verified 東京\n',...(index===3?{exitCode:0,outputSha256:hash('verified 東京\n'),outputHashScope:'recorded-output',excerptSha256:hash('verified 東京\n'),recordedOutputCharacters:12}:{})};
        return [{role:'assistant',content:'',toolCalls:[{id:'call-'+index,name,arguments:JSON.stringify(args)}]},
            {role:'tool',toolCallId:'call-'+index,content:JSON.stringify({...body,ok:true,status:'succeeded',evidenceId:'evidence-'+index})}];
    });
}

for(const purpose of [{kind:'answer'},{kind:'review'},{kind:'plan',maxTasks:3,roles:[{id:'implementer',modelKeys:['offered-model']}]}] as WorkspaceResponsePurpose[]) {
    test(`16k ${purpose.kind}: six canonical exchanges fit after optional prefix shrink using the actual Claude wire`,()=>{
        const input=initial(),suffix=observations(),originalInput=structuredClone(input),originalSuffix=structuredClone(suffix);
        const connection:AdapterConnection={id:'claude',label:'Fixture',kind:'claude-cli',claudeSubscription:{identityHash:'fixture'}};
        const measure=(messages:Message[])=>workspaceTextRequestTokens({connection,messages,tools},purpose,false,true);
        const initialPrefix=compileContext(input);
        assert.throws(()=>packToolContext([...initialPrefix.messages,...suffix],tools,16384,4096,{measureTokens:measure}),{code:'CONTEXT'});
        const packed=packRollingContext(input,suffix,tools,16384,4096,measure);
        assert.equal(packed.inputBudgetTokens,9830);assert(packed.inputTokens<=9830);
        assert(packed.context.report.estimatedTokens<initialPrefix.report.estimatedTokens);
        assert(packed.context.report.coverage!.omittedMessages>initialPrefix.report.coverage!.omittedMessages);
        assert.equal(packed.context.messages.at(-1)!.content,goal);
        assert.deepEqual(packed.context.messages.filter(message=>message.role==='system'),initialPrefix.messages.filter(message=>message.role==='system'));
        assert.deepEqual(packed.messages.filter(message=>message.toolCalls),suffix.filter(message=>message.toolCalls));
        const toolMessages=packed.messages.filter(message=>message.role==='tool');assert.equal(toolMessages.length,6);
        for(let index=0;index<6;index++){
            const original=JSON.parse(suffix[index*2+1].content),observed=JSON.parse(toolMessages[index].content);
            for(const field of ['ok','status','action','evidenceId','document','readWindow','outputHashScope','excerptSha256','recordedOutputCharacters'])assert.deepEqual(observed[field],original[field]);
        }
        assert.deepEqual(input,originalInput);assert.deepEqual(suffix,originalSuffix);
        const prepared=prepareWorkspaceText({connection,messages:packed.messages,tools},purpose,false,true);
        const wire=prepareClaudePrompt(prepared.messages,prepared.outputSchema,true);
        assert.equal(packed.inputTokens,estimateTokens(wire.system)+estimateTokens(wire.prompt)+estimateTokens(JSON.stringify(wire.outputSchema)));
        assert(packed.inputTokens>requestTokens(packed.messages,tools),'Bridge schema and escaping are actual request costs');
    });
}

test('all bridge transports use their prepared messages/schema; image bytes remain separately reserved',()=>{
    for(const kind of ['claude-cli','codex','antigravity','openai-compatible'] as const){
        const connection:AdapterConnection={id:kind,label:kind,kind};
        const messages:Message[]=[{role:'system',content:'Trusted authority.'},{role:'user',content:'Read "quoted" 東京\ntext.'},...observations()];
        const prepared=prepareWorkspaceText({connection,messages,tools},{kind:'answer'},false,true);
        const tokens=workspaceTextRequestTokens({connection,messages,tools},{kind:'answer'},false,true);
        if(prepared.native)assert.equal(tokens,estimateTokens(prepared.native.prompt)+estimateTokens(prepared.native.systemInstructions!)+(prepared.native.outputSchema?estimateTokens(JSON.stringify(prepared.native.outputSchema)):0));
        if(kind==='claude-cli'){
            const imageMessage:Message={role:'user',content:'Attached image.',contentParts:[{type:'image_url',image_url:{url:'data:image/png;base64,'+'A'.repeat(40000)}}]};
            assert.equal(workspaceTextRequestTokens({connection,messages:[imageMessage],tools},{kind:'answer'}),workspaceTextRequestTokens({connection,messages:[{role:'user',content:imageMessage.content}],tools},{kind:'answer'}));
        }
    }
});

test('deduplicating structured schemas preserves every offered argument constraint and leaves Codex/AG parameters in text',()=>{
    for(const kind of ['claude-cli','openai-compatible','codex','antigravity'] as const){
        const prepared=prepareWorkspaceText({connection:{id:kind,label:kind,kind},messages:[],tools},{kind:'answer'},false,true);
        const instruction=prepared.messages.at(-1)!.content;
        if(kind==='codex'||kind==='antigravity'){
            assert(instruction.includes('Allowed tools and schemas: '+JSON.stringify(tools)));
        }else{
            const branches=(prepared.outputSchema!.anyOf as Array<{properties:{tool?:{enum:string[]};arguments?:unknown}}>);
            assert.equal(branches.filter(branch=>branch.properties.tool).length,tools.length);
            for(const tool of tools){
                const branch=branches.find(value=>value.properties.tool?.enum[0]===tool.name)!;
                assert.deepEqual(branch.properties.arguments,tool.parameters,'required, bounds, enum and additionalProperties stay exact');
                assert(instruction.includes(JSON.stringify({name:tool.name,description:tool.description})));
            }
            assert(!instruction.includes('Allowed tools and schemas:'));
        }
    }
});

test('mandatory authority or original arguments that cannot fit still fail before dispatch',()=>{
    const input=initial(),suffix=observations();input.instructions+='mandatory '.repeat(10000);
    assert.throws(()=>packRollingContext(input,suffix,tools,16384,4096),{code:'CONTEXT'});
    input.instructions='Mandatory authority';suffix[0].toolCalls![0].arguments=JSON.stringify({original:'不可変'.repeat(30000)});
    assert.throws(()=>packRollingContext(input,suffix,tools,16384,4096),{code:'CONTEXT'});
});
