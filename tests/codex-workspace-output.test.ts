import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareWorkspaceText, codexWorkspaceReply, codexWorkspaceSchema, workspaceTextReply } from '../src/orchestration/text-workspace-tools.ts';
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
