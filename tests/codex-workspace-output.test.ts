import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareWorkspaceText, codexWorkspaceReply, codexWorkspaceSchema, decodeCodexWorkspaceReply, workspaceTextReply } from '../src/orchestration/text-workspace-tools.ts';
import { searchWebTool, webSourceTool } from '../src/orchestration/route-web-research.ts';
import { resumeEvidenceTool } from '../src/orchestration/chat-continuation.ts';
import { toolDefinitions } from '../src/execution/index.ts';
import { validateActionArguments } from '../src/action-validation.ts';

const tools=toolDefinitions({id:'target',kind:'local',nodeId:'node',workspaceRoot:'/workspace',commands:[{id:'verify',label:'Verify',argv:['verify']}]},false,true,true,true);
const wrap=(value:unknown)=>JSON.stringify({response:value});

test('Codex workspace schema uses a strict object envelope and the exact offered tool names',()=>{
    const schema=codexWorkspaceSchema(tools,false);
    const inspect=(node:unknown)=>{
        if(!node || typeof node!=='object')return;
        if(Array.isArray(node)){for(const item of node)inspect(item);return;}
        const row=node as Record<string,unknown>;
        if(row.type==='object'){
            assert.equal(row.additionalProperties,false);
            assert.deepEqual(row.required,Object.keys(row.properties as object));
        }
        for(const value of Object.values(row))inspect(value);
    };
    inspect(schema);
    assert.equal(Object.hasOwn(schema,'anyOf'),false);
    const branch=(schema.properties as {response:{anyOf:Array<{properties:{tool?:{enum:string[]}}}>}}).response.anyOf[0];
    assert.deepEqual(branch.properties.tool?.enum,tools.map(tool=>tool.name));
});

test('Codex forwards public proposal updates without mixing them with the action or the final answer',()=>{
    const base={tool:'read_file',arguments_json:'{"path":"report.txt"}'};
    const note='Controllo il riepilogo delle prove.\nLo confronto con i risultati già registrati.';
    const reply=workspaceTextReply(codexWorkspaceReply(wrap({...base,publicUpdate:note}),tools,false)!,tools,false);
    assert.equal(reply.publicUpdate,note);
    assert.equal(reply.calls[0].arguments,base.arguments_json);
    assert.equal(reply.text,'');
    assert.equal(codexWorkspaceReply(wrap({...base,publicUpdate:'Bearer PRIVATE'}),tools,false),codexWorkspaceReply(wrap(base),tools,false));
    assert.equal(codexWorkspaceReply(wrap({...base,publicUpdate:note}),tools,true),undefined);
    assert.equal(codexWorkspaceReply(wrap({answer:'done',publicUpdate:note}),tools,false),undefined);
});

test('Codex argument JSON preserves optional omission, exact whitespace, Unicode and nested patch values',()=>{
    for(const [tool,args] of [
        ['write_file',{path:'report.txt',content:'  exact 東京\r\nlast line\n'}],
        ['read_file',{path:'report.txt'}],
        ['apply_patch',{path:'report.txt',expectedSha256:'a'.repeat(64),edits:[{before:'  exact 東京\r\n',after:'  revised Ελληνικά\r\n'}]}],
    ] as const){
        const decoded=codexWorkspaceReply(wrap({tool,arguments_json:JSON.stringify(args)}),tools,false);
        assert.ok(decoded);
        const reply=workspaceTextReply(decoded,tools,false);
        assert.equal(reply.calls.length,1);
        const actual=JSON.parse(reply.calls[0].arguments);
        assert.deepEqual(actual,args);
        assert.deepEqual(validateActionArguments(tools.find(definition=>definition.name===tool)!,actual),args);
    }
});

test('Codex transport does not repair or discard values rejected by the original action schema',()=>{
    const invalid=[{path:'report.txt',startLine:null},{path:'report.txt',startLine:'2'},{path:'report.txt',extra:true}];
    for(const args of invalid){
        const decoded=codexWorkspaceReply(wrap({tool:'read_file',arguments_json:JSON.stringify(args)}),tools,false);
        assert.ok(decoded);
        const actual=JSON.parse(workspaceTextReply(decoded,tools,false).calls[0].arguments);
        assert.deepEqual(actual,args,'No null stripping, numeric coercion or extra-field removal.');
        assert.throws(()=>validateActionArguments(tools.find(tool=>tool.name==='read_file')!,actual));
    }
});

test('Codex typed lookup aliases keep the original scope and pass the same strict envelope validation',()=>{
    const proposal=(args:unknown)=>wrap({tool:'find_files',arguments:args,publicUpdate:'Check.'});
    const decoded=codexWorkspaceReply(proposal({path:'docs',query:'report'}),tools,false);
    assert.deepEqual(JSON.parse(decoded!).arguments,{directory:'docs',query:'report'});
    for(const args of [{query:'report',path:'docs',directory:'.'},{query:'report',path:'docs',other:true},{query:'x',path:'docs'}])
        assert.equal(codexWorkspaceReply(proposal(args),tools,false),undefined);
    assert.equal(codexWorkspaceReply(proposal({path:'docs',query:'report'}),[],false),undefined);
});

test('Codex rejects prose, unoffered tools, malformed envelopes and argument JSON without producing calls',()=>{
    for(const raw of ['Done.',JSON.stringify({tool:'read_file',arguments:{path:'report.txt'}}),
        wrap({tool:'shell',arguments_json:'{}'}),wrap({tool:'read_file',arguments_json:'{'}),
        wrap({tool:'read_file',arguments_json:'null'}),wrap({tool:'read_file',arguments_json:'[]'}),
        wrap({tool:'read_file',arguments_json:'{}',extra:true}),JSON.stringify({response:{answer:'done'},extra:true})])
        assert.equal(codexWorkspaceReply(raw,tools,false),undefined,raw);
    assert.deepEqual(JSON.parse(codexWorkspaceReply(wrap({answer:'No tool required.'}),tools,false)!),{answer:'No tool required.'});
});

test('Codex reviewer retains the existing review contract and cannot propose a writer tool',()=>{
    const readOnly=tools.filter(tool=>!['write_file','apply_patch','create_directory','run_command'].includes(tool.name));
    const review={approved:false,issues:['Missing evidence'],summary:'Read current sources.'};
    assert.deepEqual(JSON.parse(codexWorkspaceReply(wrap({review_json:JSON.stringify(review)}),readOnly,true)!),review);
    assert.equal(codexWorkspaceReply(wrap({answer:'Approved.'}),readOnly,true),undefined);
    assert.equal(codexWorkspaceReply(wrap({review_json:'{}'}),readOnly,true),undefined);
    assert.equal(codexWorkspaceReply(wrap({tool:'write_file',arguments_json:'{"path":"x","content":"y"}'}),readOnly,true),undefined);
});

test('Codex workspace guidance uses one final envelope for proposals and receipts',()=>{
    const wire=prepareWorkspaceText({connection:{id:'c',label:'Test',kind:'codex',accountId:'a'},
        tools,messages:[{role:'user',content:'Inspect the project.'}]},false,true);
    const system=wire.native?.systemInstructions ?? '';
    assert.match(system,/Never send proposals in commentary/);
    const example=system.match(/Propose a tool with exactly one JSON object: (.+?)\. Serialized/)?.[1];
    assert.ok(example);
    const response=JSON.parse(example).response;
    assert.deepEqual(response.arguments,{key:'value'});
    assert.doesNotMatch(system,/finish with \{"answer"/);
});

test('Codex search proposals preserve typed arguments and reject mixed or unoffered tools',()=>{
    const search=tools.find(t=>t.name==='search_files')!;
    const args={query:'"function" 東京',directory:'src/motore.ts'};
    const raw={tool:search.name,arguments:args,publicUpdate:'Cerco la funzione.'};
    const schema=codexWorkspaceSchema([search],false,true);
    validateActionArguments({name:'proposal',parameters:schema},JSON.parse(wrap(raw)));
    const decoded=codexWorkspaceReply(wrap(raw),[search],false)!;
    assert.deepEqual(JSON.parse(decoded).arguments,args);
    assert.deepEqual(validateActionArguments(search,JSON.parse(decoded).arguments),args);
    for(const bad of [{...raw,arguments_json:'{}'},{...raw,arguments:{...args,extra:true}},
        {...raw,tool:'search_web'},{...raw,arguments:{query:7}}])
        assert.equal(codexWorkspaceReply(wrap(bad),[search],false),undefined);
    assert.equal(codexWorkspaceReply(wrap(raw),[],false),undefined);
});

test('Codex requests typed read arguments only, including pagination, host aliases, and exact line windows',()=>{
    const reads=[...tools,
        {name:'rpc_health',description:'Status',parameters:{type:'object',properties:{resource:{type:'string',enum:['primary']}},required:['resource'],additionalProperties:false}},
        {name:'disk_usage',description:'Space',parameters:{type:'object',properties:{},required:[],additionalProperties:false}},
    ];
    const schema=codexWorkspaceSchema(reads,false,true);
    const validate=(response:unknown)=>validateActionArguments({name:'proposal',parameters:schema},{response});
    for (const [tool,args] of [
        ['list_files',{}],['list_files',{directory:'app',cursor:'next'}],['list_files',{cursor:'next'}],
        ['read_file',{path:'a.ts'}],['read_file',{path:'b.ts',startLine:7}],['read_file',{path:'c.ts',endLine:10}],
        ['read_file',{path:'directory/"quoted" 東京.ts',startLine:5,endLine:9}],['find_files',{query:'engine',directory:'src'}],
        ['rpc_health',{resource:'primary'}],['disk_usage',{}]
    ] as const) {
        const proposal={tool,arguments:args,publicUpdate:'Check.'};
        validate(proposal);
        const decoded=codexWorkspaceReply(wrap(proposal),reads,false)!;
        assert.deepEqual(JSON.parse(decoded),proposal);
        assert.throws(()=>validate({tool,arguments_json:JSON.stringify(args),publicUpdate:'Check.'}));
        assert.ok(codexWorkspaceReply(wrap({tool,arguments_json:JSON.stringify(args)}),reads,false),'older clients remain readable');
    }
    for (const [tool,args] of [['list_files',{other:true}],['read_file',{path:'a',startLine:0}],
        ['find_files',{query:'x'}],['rpc_health',{resource:'not-offered'}],['disk_usage',{resource:'extra'}],
        ['write_file',{path:'x',content:7}]] as const) {
        assert.throws(()=>validate({tool,arguments:args,publicUpdate:'Check.'}));
    }
});

test('Codex source reads preserve URL and receipt selectors, page controls, and the original bounds',()=>{
    const observed={provider:'Documentation' as const,observedAt:'2026-01-01',query:'test',evidenceId:'ev_test',
        sources:[{url:'https://docs.example.org/page',title:'Doc',excerpt:'Text'}]};
    const inventory=[searchWebTool,...webSourceTool(observed.evidenceId,[observed])];
    const schema=codexWorkspaceSchema(inventory,false,true);
    const validate=(response:unknown)=>validateActionArguments({name:'proposal',parameters:schema},{response});
    const url=observed.sources[0].url;
    for(const args of [{url},{url,render:'javascript',startLine:100,query:'東京'},{source:1,startLine:8},{source:1,evidenceId:'ev_test',render:'auto'}]) {
        const proposal={tool:'open_web_source',arguments:args,publicUpdate:'Check.'};
        validate(proposal);
        const decoded=codexWorkspaceReply(wrap(proposal),inventory,false)!;
        assert.deepEqual(validateActionArguments(inventory[1],JSON.parse(decoded).arguments),args);
    }
    for (const args of [{},{source:1,url},{source:0},{url,render:'other'},{url,startLine:0},{url,evidenceId:'ev_test'}])
        assert.throws(()=>validate({tool:'open_web_source',arguments:args,publicUpdate:'Check.'}));
    assert.throws(()=>validate({tool:'open_web_source',arguments_json:JSON.stringify({url})}));
    assert.equal(codexWorkspaceReply(wrap({tool:'open_web_source',arguments:{source:1},publicUpdate:'Check.'}),webSourceTool(undefined),false),undefined);
});

test('malformed transport diagnostics contain only a bounded category and no provider payload',()=>{
    for(const [text,toolFormatIssue] of [
        ['{"PRIVATE":"','invalid_json'],[wrap({answer:'PRIVATE',extra:1}),'invalid_envelope'],
        [wrap({tool:'PRIVATE',arguments_json:'{}'}),'unoffered_tool'],
        [wrap({tool:'read_file',arguments_json:'{PRIVATE'}),'invalid_arguments'],
        [wrap({tool:'read_file',arguments:{path:'PRIVATE',startLine:'2'},publicUpdate:'Check.'}),'invalid_arguments'],
        [wrap({answer:'  '}),'empty_answer']
    ]) assert.deepEqual(decodeCodexWorkspaceReply(text,tools,false),{text:'',toolFormatIssue});
    for (const [text,issue] of [['{"PRIVATE"','invalid_json'],['{"PRIVATE":1}','invalid_envelope'],
        ['{"tool":"PRIVATE","arguments":{}}','unoffered_tool'],['{"tool":"read_file","arguments":"PRIVATE"}','invalid_arguments'],
        ['{"answer":""}','empty_answer']]) {
        const reply=workspaceTextReply(text,tools,false);
        assert.deepEqual(reply,{text:'',calls:[],recovered:true,malformed:true,toolFormatIssue:issue});
    }
});

test('final-only instructions and schemas offer a single answer and reject new calls across transports',()=>{
    for (const kind of ['codex','claude-cli','antigravity','openai-compatible'] as const) {
        const prepared=prepareWorkspaceText({connection:{id:'c',label:'Fixture',kind},tools:[],messages:[]},false,true,true);
        const system=prepared.native?.systemInstructions ?? prepared.messages.at(-1)!.content;
        assert.match(system,/No tools are available/);
        assert.doesNotMatch(system,/Propose a tool|arguments_json|Allowed tools/);
        const shape=(obj:unknown)=>kind==='codex' ? {response:obj} : obj;
        const check=(obj:unknown)=>validateActionArguments({name:'proposal',parameters:prepared.native?.outputSchema ?? prepared.outputSchema!},shape(obj));
        check({answer:'Done.'});
        assert.ok(system.includes(JSON.stringify(shape({answer:'your final answer'}))));
        assert.throws(()=>check({tool:'read_file',arguments:{path:'main.ts'},publicUpdate:'Check.'}));
        assert.throws(()=>check({tool:'read_file',arguments_json:'{}'}));
    }
});

test('Codex resume uses typed receipt, patch and command variants without nested JSON strings',()=>{
    const inventory=[resumeEvidenceTool,...toolDefinitions({id:'target',kind:'local',nodeId:'node',workspaceRoot:'/workspace',
        commandSandbox:'linux-bwrap-v1',commands:[{id:'verify',label:'Verify',argv:['verify']}]},false,true,true,true,true)];
    const parameters=codexWorkspaceSchema(inventory,false,true);
    const valid=(tool:string,args:unknown)=>{
        const value={tool,arguments:args,publicUpdate:'Check.'};
        validateActionArguments({name:'proposal',parameters},{response:value});
        const decoded=JSON.parse(codexWorkspaceReply(wrap(value),inventory,false)!);
        assert.deepEqual(validateActionArguments(inventory.find(t=>t.name===tool)!,decoded.arguments),args);
        assert.throws(()=>validateActionArguments({name:'proposal',parameters},{response:{tool,arguments_json:JSON.stringify(args)}}));
    };
    for(const args of [{},{cursor:'16'},{cursor:'32'},{evidenceId:'ev_valid'}]) valid('read_turn_evidence',args);
    valid('apply_patch',{path:'x',expectedSha256:'c'.repeat(64),edits:[{before:'  test\r\n',after:'  revised "test"\n'}]});
    valid('write_file',{path:'notes.md',content:'  text\n'});
    valid('create_directory',{path:'output'});
    valid('run_command',{recipeId:'verify'});
    valid('run_command',{executable:'node',args:['--version'],cwd:'.'});
    for(const [tool,args] of [['read_turn_evidence',{cursor:16}],['read_turn_evidence',{cursor:'16',evidenceId:'ev_other'}],
        ['run_command',{recipeId:'verify',executable:'node',args:[]}],['write_file',{path:'x'}],['apply_patch',{path:'x',edits:[]}]] as const)
        assert.throws(()=>validateActionArguments({name:'proposal',parameters},{response:{tool,arguments:args,publicUpdate:'Check.'}}));
});
