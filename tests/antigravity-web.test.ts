import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { AntigravityWebLookup } from '../src/adapters/vendor/backends/antigravity-web.ts';
import { AntigravitySandboxUnavailable } from '../src/adapters/antigravity-text.ts';
import { runNativeAgent } from '../src/adapters/native.ts';

test('Antigravity binds permission to the specific ACP search name, id and public query', () => {
    const lookup = new AntigravityWebLookup('OpenCode');
    const tool = {toolCallId:'one',kind:'search',name:'search_web',rawInput:{query:'OpenCode'}};
    assert.equal(lookup.permits({...tool, name:'read_file', title:'search_web'}),false);
    assert.equal(lookup.permits({...tool, rawInput:{query:'something else'}}),false);
    assert.equal(lookup.permits({...tool, rawInput:{query:'OpenCode',data:'unrelated'}}),false);
    assert.throws(() => lookup.observe({kind:'search',toolCallId:'ambiguous',title:'search_web'}),{code:'WEB_SEARCH_UNSUPPORTED'});
    lookup.observe({...tool,rawInput:{},status:'pending'});
    assert.equal(lookup.permits({toolCallId:'one'}),false);
    lookup.observe({...tool,status:'pending'});
    assert.equal(lookup.permits({toolCallId:'unknown'}),false);
    assert.equal(lookup.permits({toolCallId:'one'}),true);
    assert.throws(() => lookup.observe({toolCallId:'one',name:'run_command',status:'completed'}),{code:'NATIVE_WEB_TOOL_DENIED'});
    lookup.observe({toolCallId:'one',status:'in_progress',content:[{type:'content',content:{type:'text',text:'Observed summary'}}]});
    assert.equal(lookup.research(),undefined);
    lookup.observe({toolCallId:'one',status:'completed'});
    assert.equal(lookup.research()?.summary,'Observed summary');
    assert.equal(lookup.permits(tool),false);
});

test('Antigravity searches within its existing namespace using only the public query and reports completed tool sources',async t=>{
    const temp = await mkdtemp(path.join(tmpdir(),'yed1z-agy-web-'));
    t.after(() => rm(temp,{recursive:true,force:true}));
    const profile = path.join(temp,'profile');
    const dir = path.join(profile,'gemini/antigravity-cli');
    await mkdir(dir,{recursive:true,mode:0o700});
    await writeFile(path.join(dir,'antigravity-oauth-token'),'fixture',{mode:0o600});
    const cli = path.join(temp,'agy');
    const script = `#!/runtime/node
const fs=require('node:fs'), assert=require('node:assert/strict');
if(process.argv.includes('--help')) { console.log('  --agent   Agent');process.exit(0); }
const args=process.argv.slice(2);
if(args[0]==='agents') { console.log('yed1z-web');process.exit(0); }
assert.deepEqual(args.slice(-2),['--agent','yed1z-web']);
const agent=fs.readFileSync('/home/agent/.gemini/config/agents/yed1z-web.md','utf8');
assert.equal(agent.split('tools:')[1].split('mainAgent:')[0].trim(),'- search_web');
assert.deepEqual(JSON.parse(fs.readFileSync('/home/agent/.gemini/antigravity-cli/settings.json','utf8')),{useG1Credits:false,toolPermission:'strict'});
const send=value=>console.log(JSON.stringify({jsonrpc:'2.0',...value}));
const update=payload=>send({method:'session/update',params:{sessionId:'s',update:payload}});
let promptId;
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const {id,method,params,result}=JSON.parse(line);
  if(method==='initialize') return send({id,result:{protocolVersion:1}});
  if(method==='session/new') return send({id,result:{sessionId:'s'}});
  if(method==='session/prompt'){
    promptId=id;
    assert.deepEqual(params.prompt,[{type:'text',text:'OpenCode'}]);
    update({sessionUpdate:'tool_call',toolCallId:'lookup',name:'search_web',kind:'search',status:'pending',rawInput:{Query:'OpenCode'}});
    return send({id:'approval',method:'session/request_permission',params:{sessionId:'s',toolCall:{toolCallId:'lookup'},options:[{kind:'allow_once',optionId:'yes'},{kind:'reject_once',optionId:'no'}]}});
  }
  if(id==='approval'){
    assert.equal(result.outcome.optionId,'yes');
    update({sessionUpdate:'tool_call_update',toolCallId:'lookup',status:'completed',rawOutput:{groundingChunks:[{web:{uri:'https://example.org/doc',title:'Observed source'}}]}});
    update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Unverified assistant link https://example.net/fake'}});
    send({id:promptId,result:{stopReason:'end_turn'}});
  }
});`;
    await writeFile(cli,script,{mode:0o700});
    try {
        const result = await runNativeAgent({
            connection:{id:'agy',kind:'antigravity',label:'Fixture',command:cli,isolatedProfilePath:profile,includedUsageOnly:true},
            model:{id:'current'},cwd:temp,prompt:'Local workspace context that must remain private',webSearch:true,webQuery:'OpenCode',
            isolatedText:true,readOnly:true,signal:AbortSignal.timeout(10_000),onEvent:()=>{},approve:async()=>false
        });
        assert.equal(result.webResearch?.provider,'Antigravity');
        assert.deepEqual(result.webResearch?.sources,[{url:'https://example.org/doc',title:'Observed source',excerpt:''}]);
    } catch (error) {
        if (!(error instanceof AntigravitySandboxUnavailable)) throw error;
        t.skip('Host lacks isolated namespace or channels: '+error.prerequisite);
    }
});

test('Antigravity 1.5.29 completed search_web without rawOutput returns grounded summary, never scrapes markdown links from prose, and exposes safe diagnostics', () => {
    const query = 'SQLite WAL mode official docs';
    const lookup = new AntigravityWebLookup(query);
    lookup.observe({
        sessionUpdate: 'tool_call',
        toolCallId: 'call_1',
        kind: 'search',
        name: 'search_web',
        title: '"SQLite WAL mode official docs" on Web',
        status: 'in_progress',
        rawInput: { query },
    });
    lookup.observe({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call_1',
        kind: 'search',
        name: 'search_web',
        title: '"SQLite WAL mode official docs" on Web',
        status: 'completed',
        rawInput: { query },
    });
    const proseWithLink = 'SQLite WAL mode lets readers and writers proceed concurrently ([SQLite WAL](https://sqlite.org/wal.html)).';
    const receipt = lookup.research(proseWithLink);
    assert.ok(receipt);
    assert.equal(receipt.provider, 'Antigravity');
    assert.equal(receipt.query, query);
    assert.equal(receipt.summary, proseWithLink);
    assert.deepEqual(receipt.sources, []);
    const diag = lookup.diagnostics();
    assert.equal(diag.framesSeen, 2);
    assert.equal(diag.matchedCalls, 2);
    assert.equal(diag.completed, true);
    assert.equal(diag.sourcesCount, 0);
    assert.equal(diag.hasToolOutput, false);
    assert.deepEqual(diag.seenToolNames, ['search_web']);
    assert.deepEqual(diag.seenInputKeys, ['query']);
    assert.equal(JSON.stringify(diag).includes(query), false);

    // Uncompleted call never promotes assistant prose even when observed
    const incomplete = new AntigravityWebLookup(query);
    incomplete.observe({
        sessionUpdate: 'tool_call',
        toolCallId: 'call_2',
        kind: 'search',
        name: 'search_web',
        status: 'in_progress',
        rawInput: { query },
    });
    assert.equal(incomplete.research(proseWithLink), undefined);
    assert.equal(incomplete.diagnostics().completed, false);
});
