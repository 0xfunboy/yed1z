import assert from 'node:assert/strict';
import test from 'node:test';
import {checkpointDraft,compileContext,estimateTokens,type ContextInput} from '../src/context.ts';
import type {ChatMessage,Project} from '../src/contracts.ts';
import type {AdapterConnection,Message} from '../src/adapters/types.ts';
import {toolDefinitions} from '../src/execution/index.ts';
import {searchWebTool,webSourceTool} from '../src/orchestration/route-web-research.ts';
import {packRollingContext,packToolContext,requestTokens,toolSchemaTokens,type ReadArchive,type VerifyContextEffect} from '../src/tool-context.ts';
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

test('only Claude deduplicates schemas; compatible HTTP grammar still receives all argument contracts in prompt text',()=>{
    for(const kind of ['claude-cli','openai-compatible','codex','antigravity'] as const){
        const prepared=prepareWorkspaceText({connection:{id:kind,label:kind,kind},messages:[],tools},{kind:'answer'},false,true);
        const instruction=prepared.messages.at(-1)!.content;
        if(kind!=='claude-cli'){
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

test('long continuations retire entire successful read batches only, retaining the latest observation and effect receipts',()=>{
    const input:ContextInput={project,goal:'Verify each module.',history:[],memories:[],retrieved:[],
        instructions:'Preserve authority.',contextWindow:8192,maxOutputTokens:2048};
    const suffix:Message[]=[];
    for(let i=0;i<80;i++){
        const calls=[0,1].map(n=>({id:'c-'+i+'-'+n,name:i===2 && n===0?'write_file':'read_file',arguments:JSON.stringify({path:'file-'+i})}));
        suffix.push({role:'assistant',content:'',toolCalls:calls});
        for(const call of calls) suffix.push({role:'tool',toolCallId:call.id,content:JSON.stringify({
            ok:i!==3,status:i===3?'denied':i===4?'uncertain':'succeeded',evidenceId:'ev-'+call.id,output:'Observed '.repeat(30)})});
    }
    const original=structuredClone(suffix);
    const packed=packRollingContext(input,suffix,[],8192,2048);
    assert.deepEqual(suffix,original);
    assert(packed.inputTokens<=packed.inputBudgetTokens);
    assert.equal(requestTokens(packed.messages),packed.inputTokens);
    assert(packed.messages.some(row=>row.content.includes('PARTIAL TOOL HISTORY')));
    assert.match(packed.archived!.digest,/^[a-f0-9]{64}$/);
    const retired = new Set(packed.archived!.evidenceIds);
    assert(retired.has('ev-c-0-0'));
    for(const i of [2,3,4,79]) for(const n of [0,1]) assert(!retired.has('ev-c-'+i+'-'+n));
    const kept=packed.messages.filter(row=>row.toolCalls||row.role==='tool');
    assert.equal(kept.length%3,0);
    for(let index=0;index<kept.length;index+=3){
        const calls=kept[index].toolCalls!;
        assert.deepEqual(calls.map(call=>call.id),kept.slice(index+1,index+3).map(result=>result.toolCallId));
        for(const call of calls)assert(!retired.has('ev-'+call.id));
    }
    assert.equal(kept.length/3*2 + retired.size,160);
    assert.deepEqual(kept.slice(-3),suffix.slice(-3));
    const expanded=packRollingContext({...input,contextWindow:65536},suffix,[],65536,2048);
    assert.equal(expanded.archived,undefined);
    assert.deepEqual(expanded.messages.slice(-suffix.length),suffix);
    for(const row of suffix)if(row.toolCalls)for(const call of row.toolCalls)call.name='run_command';
    assert.throws(()=>packRollingContext(input,suffix,[],8192,2048),{code:'CONTEXT'});
});

test('wire amplification cannot skip a feasible mandatory prefix when optional history is dropped',()=>{
    const input:ContextInput={project,goal:'Preserve this mandatory goal. '.repeat(30),history:[],memories:[],retrieved:[],
        instructions:'Preserve authority and original arguments. '.repeat(10),contextWindow:4096,maxOutputTokens:1024};
    const connection:AdapterConnection={id:'claude',kind:'claude-cli',label:'Fixture',claudeSubscription:{identityHash:'fixture'}};
    const measure=(messages:Message[])=>workspaceTextRequestTokens({connection,messages,tools:[]},{kind:'answer'},false,true);
    const withoutHistory=compileContext(input),budget=Math.floor(4096*.85)-1024;
    // Exceed the wire budget even with the shorter answer-only instructions.
    input.history=[{id:'escaped-prior-turn',role:'user',runId:'past',text:'\\"'.repeat(2600),status:'complete',createdAt}];
    const initialPrefix=compileContext(input),initialWire=measure(initialPrefix.messages);
    assert(initialWire>budget);assert(measure(withoutHistory.messages)<=budget);
    assert(initialPrefix.report.estimatedTokens-(initialWire-budget)<estimateTokens(input.instructions)+estimateTokens(input.goal),
        'The measured wire excess overshoots the mandatory logical prefix');
    const original=structuredClone(input);
    const packed=packRollingContext(input,[],[],4096,1024,measure);
    assert(packed.inputTokens<=budget);
    assert.equal(packed.context.messages.at(-1)!.content,input.goal);
    assert.equal(packed.context.messages[0].content,input.instructions);
    assert.equal(packed.context.report.sources.find(source=>source.id==='escaped-prior-turn')!.included,false);
    assert.deepEqual(input,original);
});

test('the mandatory floor preserves every required source and records optional omissions without changing originals',()=>{
    const input=initial();input.contextWindow=65536;
    input.web={id:'required-web',research:{provider:'Documentation',observedAt:createdAt,evidenceId:'web-evidence',sources:[
        {url:'https://example.org/source',title:'Observed source',excerpt:'Original observed passage.',retrieval:'page'}]}};
    input.terminal={id:'required-terminal',title:'Canonical command',output:'exit=0; observed output'};
    input.reviewScope={runId:'current',taskId:'review-task',iteration:1,observations:[{evidenceId:'optional-receipt',ok:true}],omittedObservations:0,sourceRuns:{}};
    input.attachmentText=[{id:'required-image',name:'image.png',content:'Image supplied.',image:true},
        {id:'required-diff',name:'selection.diff',content:'Exact selected diff.',diffSelection:true},
        {id:'optional-document',name:'reference.txt',content:'Optional reference.'}];
    const original=structuredClone(input),full=compileContext(input),minimum=compileContext(input,{omitOptionalSources:true});
    const required=new Set(['system','goal','provenance:current','review:review-task','required-web','required-terminal','required-image','required-diff']);
    assert.deepEqual(new Set(minimum.report.sources.filter(source=>source.included).map(source=>source.id)),required);
    for(const source of minimum.report.sources.filter(source=>source.included))
        assert.deepEqual(source,full.report.sources.find(row=>row.id===source.id),'Mandatory content, identity and cost remain unchanged');
    assert(minimum.messages.every(message=>full.messages.some(original=>JSON.stringify(original)===JSON.stringify(message))));
    assert.equal(minimum.messages.find(message=>message.imageAttachmentId==='required-image')?.imageAttachmentId,'required-image');
    assert.equal(minimum.report.coverage!.omittedMessages,input.history.length);
    assert(minimum.report.sources.filter(source=>!required.has(source.id)).every(source=>!source.included));
    assert.deepEqual(input,original);
});

test('an actually oversized mandatory wire still fails with immutable original arguments and receipts',()=>{
    const input:ContextInput={project,goal:'Preserve the goal.',history:[],memories:[],retrieved:[],instructions:'Authority remains required.',contextWindow:4096,maxOutputTokens:1024};
    const suffix:Message[]=[{role:'assistant',content:'',toolCalls:[{id:'call',name:'read_file',arguments:JSON.stringify({path:'\\"'.repeat(1500)})}]},
        {role:'tool',toolCallId:'call',content:JSON.stringify({ok:false,evidenceId:'evidence',error:'PATH_DENIED'})}];
    const connection:AdapterConnection={id:'claude',kind:'claude-cli',label:'Fixture',claudeSubscription:{identityHash:'fixture'}};
    const measure=(messages:Message[])=>workspaceTextRequestTokens({connection,messages,tools:[]},{kind:'answer'},false,true);
    const minimum=compileContext(input,{omitOptionalSources:true}),original=structuredClone(suffix);
    assert(measure([...minimum.messages,...suffix])>Math.floor(4096*.85)-1024);
    assert.throws(()=>packRollingContext(input,suffix,[],4096,1024,measure),{code:'CONTEXT'});
    assert.deepEqual(suffix,original);
});

test('every bridge carries canonical observations without repeated escaping and preserves noncanonical data verbatim',()=>{
    const body={ok:true,evidenceId:'receipt',action:{runId:'run',argumentDigest:hash('original arguments')},
        output:'Unicode 東京, quotes "value", backslash \\, newline\n',outputSha256:hash('recorded output'),
        contextExcerpt:{coverage:'partial',originalObservationSha256:hash('original receipt')}};
    const canonical=JSON.stringify(body);
    const strings=['plain tool output','"foo"','null','true','42',' {"ok":true}', '{"same":1,"same":2}', '{"number":9007199254740993}', '{"number":-0}', '{"escaped":"\\u6771"}'];
    const args='{ "path" : "literal\\\\path", "line": 1 }';
    for(const kind of ['claude-cli','codex','antigravity','openai-compatible'] as const){
        const connection:AdapterConnection={id:kind,label:kind,kind,...(kind==='claude-cli'?{claudeSubscription:{identityHash:'fixture'}}:{})};
        const source:Message[]=[{role:'assistant',content:'',toolCalls:[{id:'call',name:'read_file',arguments:args}]},
            ...[canonical,...strings].map((content,index):Message=>({role:'tool',toolCallId:'result-'+index,content}))];
        const original=structuredClone(source),prepared=prepareWorkspaceText({connection,messages:source,tools},{kind:'answer'},false,true);
        const wireHistory=prepared.native?JSON.parse(prepared.native.prompt) as Message[]:
            kind==='claude-cli'?JSON.parse(prepareClaudePrompt(prepared.messages,prepared.outputSchema,true).prompt) as Message[]:prepared.messages;
        const delivered=wireHistory.filter(message=>message.role!=='system').map(message=>JSON.parse(message.content));
        assert.equal(delivered[0].workspaceProposals[0].arguments,args);
        assert.deepEqual(delivered[1].workspaceResult,body);
        assert.equal(JSON.stringify(delivered[1].workspaceResult),canonical);
        for(let index=0;index<strings.length;index++)assert.equal(delivered[index+2].workspaceResult,strings[index]);
        assert.deepEqual(delivered.slice(1).map(item=>item.id),source.slice(1).map(message=>message.toolCallId));
        assert.deepEqual(source,original);
    }
});

test('multi-day chat retires each read once while keeping receipts, original arguments and cumulative coverage',()=>{
    const input:ContextInput={project,goal:'Verify every module.',history:[],memories:[],retrieved:[],
        instructions:'Retain the original objective.',contextWindow:8192,maxOutputTokens:2048};
    let history:Message[]=[];
    let archive:import('../src/tool-context.ts').ReadArchive|undefined;
    const retired=new Set<string>();
    const exchanges=1024;
    for(let i=0;i<exchanges;i++){
        const call={id:'call-'+i,name:i===2?'write_file':'read_file',arguments:JSON.stringify({path:'file-'+i})};
        const output='Row '+i+': '+('reference '.repeat(60));
        history.push({role:'assistant',content:'',toolCalls:[call]},{
            role:'tool',toolCallId:call.id,content:JSON.stringify({ok:true,status:'succeeded',evidenceId:'ev-'+i,output})});
        const packed=packRollingContext(input,history,[],8192,2048,undefined,archive);
        history=packed.retained;
        archive=packed.archiveSummary;
        for(const id of packed.archived?.evidenceIds ?? []){
            assert(!retired.has(id));
            retired.add(id);
        }
        assert.equal(history.length/2+retired.size,i+1);
        assert.equal(archive?.count ?? 0,retired.size);
        assert.deepEqual(history.at(-2)?.toolCalls,[call]);
        assert.equal(JSON.parse(history.at(-1)!.content).output,output);
        if(archive){
            const notices=packed.messages.filter(m=>m.content.startsWith('PARTIAL TOOL HISTORY.'));
            assert.equal(notices.length,1);
            assert(notices[0].content.includes(retired.size+' earlier read-only calls'));
            assert.deepEqual(archive.recent.map(item=>item.evidenceId),[...retired].slice(-4));
            assert(archive.recent.length<=4);
        }
    }
    assert(!retired.has('ev-2'));
    assert.equal(history[0].toolCalls?.[0]?.id,'call-2');
    assert(retired.size>exchanges-40);
});

function workspaceExchange(i:number,name:string,args:unknown,failed=false):Message[] {
    const call={id:'call-'+i,name,arguments:JSON.stringify(args)};
    const action={tool:call.name,callId:call.id,argumentDigest:hash(call.arguments),runId:'current',taskId:'task',attemptId:'attempt'};
    return [{role:'assistant',content:'',toolCalls:[call]}, {role:'tool',toolCallId:call.id,content:JSON.stringify({
        ok:!failed,status:failed?'failed':'succeeded',evidenceId:'ev-'+i,action,output:'Observation '+i,
        ...(name==='write_file' && {changedFiles:['module-'+i+'.ts']})})}];
}

test('a 272k Codex chat survives 260 and 509 mixed actions without increasing the wire budget or replaying journal entries',()=>{
    const window=272000, reserved=4096, input={...initial(),contextWindow:window};
    const connection:AdapterConnection={id:'codex',label:'Fixture',kind:'codex'};
    const measure=(messages:Message[])=>workspaceTextRequestTokens({connection,messages,tools},{kind:'answer'},true,true);
    const journal=new Map<string,Parameters<VerifyContextEffect>[0]>();
    const verified:VerifyContextEffect=receipt=>{
        assert.deepEqual(receipt,journal.get(receipt.evidenceId));
        return true;
    };
    const omitted=new Set<string>(),effects=new Set<string>();
    let history:Message[]=[],previous:ReadArchive|undefined;
    for(let i=0;i<509;i++) {
        // 27 edits with quoted multiline source, 91 successful commands, 9
        // nonzero exits and 382 reads. No original source or output in the test.
        const k=Math.floor(i/4),effect=i%4===1,write=effect && k%4===0 && k<108,failed=effect && k%4===1 && k<36;
        const name=!effect?'read_file':write?'write_file':'run_command';
        const args=!effect?{path:'module-'+i+'.ts'}:write?{path:'module-'+i+'.ts',content:'export const value = "東京";\n'.repeat(920)}:
            {executable:'node',args:['-e','console.log("result '+i+'")']};
        const rows=workspaceExchange(i,name,args,failed);
        history.push(...rows);
        if(effect)journal.set('ev-'+i,{tool:name,callId:'call-'+i,evidenceId:'ev-'+i,argumentDigest:hash(JSON.stringify(args)),status:failed?'failed':'succeeded'});
        if(i!==259 && i!==508)continue;
        const original=structuredClone(history);
        // A successful-looking wire result on its own cannot relax the guard.
        assert.throws(()=>packRollingContext(input,history,tools,window,reserved,measure,previous),{code:'CONTEXT'});
        const packed=packRollingContext(input,history,tools,window,reserved,measure,previous,verified);
        assert.deepEqual(history,original);
        assert.equal(packed.inputBudgetTokens,227104);
        assert.equal(packed.inputTokens,measure(packed.messages));
        assert(packed.inputTokens<=packed.inputBudgetTokens);
        assert.equal(packed.messages[0].content,input.instructions);
        assert(packed.messages.some(row=>row.role==='user' && row.content===goal));
        assert.deepEqual(packed.retained.slice(-2),rows);
        for(const id of packed.archived!.evidenceIds) {
            assert(!omitted.has(id));
            omitted.add(id);
        }
        for(const id of packed.archived!.effectEvidenceIds!) {
            assert(journal.has(id) && omitted.has(id) && !effects.has(id));
            effects.add(id);
        }
        previous=packed.archiveSummary!;
        assert.equal(previous.count,omitted.size);
        assert.equal(previous.effectCount,effects.size);
        assert.equal(previous.failedCount,[...effects].filter(id=>journal.get(id)?.status==='failed').length);
        assert(previous.recentEffects!.length<=4);
        assert.match(packed.messages[1].content,/including \d+ failed commands.*Do not replay actions/);
        assert.doesNotMatch(packed.messages[1].content,/module-|export const|console\.log|Observation/);
        history=packed.retained;
        assert.equal(history.length/2+omitted.size,i+1);
        for(let n=0;n<history.length;n+=2){
            const call=history[n].toolCalls![0],receipt=JSON.parse(history[n+1].content);
            assert.equal(call.id,history[n+1].toolCallId);
            assert.equal(hash(call.arguments),receipt.action.argumentDigest);
            assert(!omitted.has(receipt.evidenceId));
        }
    }
    assert.equal(journal.size,127);
});

test('verified effects never release pending siblings, changed arguments, refusals or the latest exchange behind a coordinator hint',()=>{
    const input:ContextInput={project,goal:'Complete the work.',history:[],memories:[],retrieved:[],
        instructions:'Retain the original objective.',contextWindow:8192,maxOutputTokens:2048};
    const history:Message[]=[];
    const pinned=new Set<string>();
    for(const [i,change] of [{denied:true},{uncertain:true},{timedOut:true},{cancelled:true},{status:'pending'},
        {approvalExpired:true},{executed:false},{notRepeated:true},{status:'failed',ok:false},{evidenceId:'invalid id'},{}].entries()) {
        const [request,result]=workspaceExchange(i,'apply_patch',{path:'file-'+i});
        result.content=JSON.stringify({...JSON.parse(result.content),...change});
        if(i===10)request.toolCalls![0].arguments='{"path":"other"}';
        pinned.add(result.toolCallId!);
        history.push(request,result);
    }
    const [request,result]=workspaceExchange(12,'run_command',{executable:'git',args:['status']});
    request.toolCalls!.push({id:'sibling',name:'read_file',arguments:'{}'});
    history.push(request,result,{role:'tool',toolCallId:'sibling',content:'{"status":"pending"}'});
    pinned.add(result.toolCallId!);
    pinned.add('sibling');
    for(let i=13;i<=90;i++)history.push(...workspaceExchange(i,'write_file',{path:'module-'+i+'.ts',content:'x'.repeat(800)}));
    pinned.add('call-13');
    pinned.add('call-90');
    history.push({role:'system',content:'Use the last results.'});
    const packed=packRollingContext(input,history,[],8192,2048,undefined,undefined,row=>row.callId!=='call-13');
    const remaining=new Set(packed.retained.filter(row=>row.role==='tool').map(row=>row.toolCallId));
    for(const id of pinned)assert(remaining.has(id),id+' must remain in the protocol');
    assert(packed.archived!.effectCount!>50);
    assert.deepEqual(packed.retained.slice(-3),history.slice(-3));
});

for(const name of ['read_file','inspect_file','list_models','studio_manifest','consult_agents']) test('160 verified '+name+' pairs fit a 16K context with retrievable references',()=>{
    const input:ContextInput={project,goal:'Verify every file.',history:[],memories:[],retrieved:[],
        instructions:'Retain the original objective.',contextWindow:16384,maxOutputTokens:4096};
    const pairs:Message[]=Array.from({length:160},(_,i):Message[]=>[
        {role:'assistant',content:'',toolCalls:[{id:'call-'+i,name,arguments:JSON.stringify({path:'data/'+i+'.gguf'})}]},
        {role:'tool',toolCallId:'call-'+i,content:JSON.stringify({ok:true,status:'succeeded',evidenceId:'ev-'+i,output:'A'.repeat(680)})}
    ]).flat();
    const packed=packRollingContext(input,pairs,[],16384,4096);
    assert.ok(packed.inputTokens<=9830);
    assert.ok(packed.archived?.evidenceIds.length);
    assert.equal(packed.retained.length/2+packed.archived.evidenceIds.length,160);
    assert.equal(packed.retained.at(-1)?.toolCallId,'call-159');
    assert.equal(packed.context.messages.at(-1)?.content,input.goal);
});
