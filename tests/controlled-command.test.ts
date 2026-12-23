import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, rename, link, symlink, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { execute, executeTool, toolDefinitions, quoteRemote, getCommandCapability } from '../src/execution/index.ts';
import { executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import { editorNativeShell } from '../src/execution/editor-native-command.ts';
import { commandSandboxAvailable, COMMAND_SANDBOX, unavailableExecutable } from '../src/execution/controlled-command.ts';
import { processResourceScope, stopProcessScope } from '../src/execution/process-resources.ts';
import { recoveryFeedback } from '../src/orchestration/tool-recovery.ts';
import { workspaceActionResult } from '../src/orchestration/workspace-tool-trace.ts';
import { MAX_PROCESS_MS, processTimeout } from '../src/execution/process-limit.ts';
import { runProcess } from '../src/execution/process.ts';
import type { ExecutionApproval, ExecutionTarget } from '../src/execution/types.ts';
import { EDITOR_NATIVE_CONSENT_MS, type EditorMount } from '../src/editor-workspace-protocol.ts';
import { EditorWorkspaces } from '../src/editor-workspaces.ts';
import { Store } from '../src/store.ts';
import { sha256 } from '../src/execution/workspace.ts';
import type { Project } from '../src/contracts.ts';

test('project checks have transport headroom and explicit short timeouts are honored',()=>{
    for (const [executable,...args] of [['pnpm','run','test'],['npm.cmd','run','build'],['cargo','test'],
        ['node','--test','one.js'],['python3','-m','pytest'],['yarn','test:unit']]) {
        assert.equal(processTimeout({executable,args}),25*60_000);
        assert.equal(processTimeout({executable,args,timeoutMs:1000}),1000);
    }
    assert.ok(MAX_PROCESS_MS<1_800_000);
    for (const [executable,...args] of [['node','app.js','--test'],['node','-v'],['pnpm','test','--watch']])
        assert.equal(processTimeout({executable,args}),90_000);
});

test('literal shell checks retain the project deadline through log capture without changing argv',()=>{
    const suite='node --require ./tests/bootstrap.cjs --test --test-concurrency=4 tests/*.test.js';
    for (const [executable,...args] of [
        ['bash','-c','pnpm test'],['/bin/bash','-lc',suite+' 2>&1 | tail -60'],
        ['bash','-lc','cd BOT/project && '+suite+' > /tmp/rh-suite.log 2>&1; echo "EXIT=$?"; tail -40 /tmp/rh-suite.log'],
        ['sh','-c',suite+'; echo EXIT=$?'],['zsh','-lc',"cd 'My App' && npm run build | tee build.log"],
        ['pwsh.exe','-NoProfile','-Command','pnpm.cmd run build'],['cmd.exe','/c','npm test'],
        ['sh','-c','python3 -m pytest'],['bash','-c','cargo test'],['sh','-c','vitest run'],
    ]) {
        const original=[...args];
        assert.equal(processTimeout({executable,args}),MAX_PROCESS_MS,args.join(' '));
        assert.equal(processTimeout({executable,args,timeoutMs:1000}),1000);
        assert.deepEqual(args,original);
    }
});

test('shell arguments, unrelated scripts and watches keep the short deadline',()=>{
    for (const script of ['echo npm test','echo "node --test"','node app.js --test','node --eval payload --test',
        'node --test --watch','npm test -- --watchAll','pnpm run test:watch','tsc -w','cargo run test',
        'cd repo && echo pnpm test','echo ok; npm test','npm test && npm publish','npm test | tail -f',
        'npm test; sleep 12','npm test \n other','npm test $(echo ok)','pnpm test > "$LOG"'])
        assert.equal(processTimeout({executable:'bash',args:['-lc',script]}),90_000,script);
    for (const [executable,...args] of [['bash','file.sh','npm test'],['sh','-c','npm test','extra'],
        ['powershell','-File','pnpm test'],['cmd','/k','npm test'],['node','-e','npm test']])
        assert.equal(processTimeout({executable,args}),90_000);
});

async function fixture(t:test.TestContext) {
    const root=await mkdtemp(path.join(os.tmpdir(),'yed1z-controlled-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const target:ExecutionTarget={id:'terminal-fixture',nodeId:'fixture',kind:'local',workspaceRoot:root,commands:[],commandSandbox:COMMAND_SANDBOX};
    const approvals:ExecutionApproval[]=[];
    const run=(args:Record<string,unknown>,approve=(async(a:ExecutionApproval)=>{approvals.push(a);return true;}),signal=AbortSignal.timeout(15000))=>
        executeTool({name:'run_command',arguments:args},{target,signal,approve},false,false,false,false,true);
    return {root,target,run,approvals};
}
const linux={skip:process.platform!=='linux'};

test('proposed commands are absent without authorization and preserve the configured recipe contract',async t=>{
    const f=await fixture(t);f.target.commands.push({id:'known',label:'Known recipe',argv:['true']});
    assert.deepEqual((toolDefinitions(f.target).find(x=>x.name==='run_command')!.parameters.properties as any).recipeId.enum,['known']);
    assert.equal(toolDefinitions(f.target,true,false,false,false,true).some(x=>x.name==='run_command'),false);
    const args={executable:'node',args:['-e','console.log("hello")']};
    await assert.rejects(executeTool({name:'run_command',arguments:args},{target:f.target,signal:AbortSignal.timeout(2000),approve:async()=>assert.fail('not offered')}),{code:'ACTION_ARGUMENTS_INVALID'});
    await assert.rejects(f.run({...args,recipeId:'known'}),{code:'ACTION_ARGUMENTS_INVALID'});
    assert.equal(f.approvals.length,0);
    const editor={...f.target,kind:'editor' as const,commandSandbox:undefined};
    assert.equal(toolDefinitions(editor,false,true,false,true,true).some(x=>x.name==='run_command'),false);
    assert.equal(toolDefinitions({...editor,commandSandbox:COMMAND_SANDBOX},false,true,false,true,true).some(x=>x.name==='run_command'),true);
});

test('tool inventory requires an actual host capability observation for servers and editors',linux,async t=>{
    const f=await fixture(t);delete f.target.commandSandbox;
    assert.equal(toolDefinitions(f.target,false,false,false,false,true).some(tool=>tool.name==='run_command'),false);
    const observed=await getCommandCapability(f.target,AbortSignal.timeout(7000));assert.equal(observed.commandSandbox,COMMAND_SANDBOX);
    assert.ok(toolDefinitions({...f.target,...observed},false,false,false,false,true).some(tool=>tool.name==='run_command'));
    const pc=await getCommandCapability({...f.target,kind:'editor'},AbortSignal.timeout(1000));assert.equal(pc.commandSandbox,undefined);assert.ok(pc.reason);
});

test('mission filename search is available on regular local workspaces with the same private path boundary',async t=>{
    const f=await fixture(t);await mkdir(path.join(f.root,'src'));await writeFile(path.join(f.root,'src/needle.txt'),'found');
    await mkdir(path.join(f.root,'.ssh'));await writeFile(path.join(f.root,'.ssh/needle-private'),'private');
    assert.ok(toolDefinitions(f.target,true).some(tool=>tool.name==='find_files'));
    const request={target:f.target,signal:AbortSignal.timeout(5000),approve:async()=>assert.fail('read only')};
    const found=await executeTool({name:'find_files',arguments:{query:'needle',directory:'src'}},request,true);
    assert.equal(found.ok,true);assert.match(found.output,/needle.txt/);assert.doesNotMatch(found.output,/needle-private/);
    await assert.rejects(executeTool({name:'find_files',arguments:{query:'needle',directory:'.ssh'}},request,true));
    await assert.rejects(executeTool({name:'find_files',arguments:{query:'needle',directory:'../'}},request,true));
});

test('aggregate resource boundary is checked before the proposed process and default long deadlines work',linux,async t=>{
    const f=await fixture(t),marker=path.join(f.root,'never.txt');
    const scoped=processResourceScope([process.execPath,'-e','require("fs").writeFileSync(process.argv[1],"unexpected")',marker],process.execPath,90000,0);
    scoped.argv[scoped.argv.indexOf('--property=MemoryMax=2147483648')]='--property=MemoryMax=1073741824';
    try {const result=await runProcess(scoped.argv,{signal:AbortSignal.timeout(6000),userSystemd:true});assert.equal(result.ok,false);assert.match(result.output,/COMMAND_RESOURCE_BOUNDARY_UNAVAILABLE/);}
    finally {await stopProcessScope(scoped.unit);}
    await assert.rejects(readFile(marker),{code:'ENOENT'});
    const valid=await f.run({executable:'node',args:['-e','console.log("long-deadline-ok")']});
    assert.equal(valid.ok,true,valid.output);assert.match(valid.output,/long-deadline-ok/);
    assert.deepEqual((valid.data as any).resources,{memoryBytes:2147483648,tasks:128,cpuPercent:100,swapBytes:0});
});

test('the verified sandbox runs literal argv at the approved cwd and records bytes, diff and limits',linux,async t=>{
    assert.equal(await commandSandboxAvailable(AbortSignal.timeout(5000)),true);
    const f=await fixture(t);await mkdir(path.join(f.root,'src'));
    const literal='$(echo must-stay-literal); `not-a-command`';
    const result=await f.run({executable:'node',args:['-e',
        'const f=require("fs");f.writeFileSync("result.txt",process.argv[1]+"\\n");console.log(process.cwd());console.log(f.readFileSync("/proc/self/limits","utf8"));',literal],cwd:'src',timeoutMs:10000});
    assert.equal(result.ok,true,result.output);
    assert.equal(await readFile(path.join(f.root,'src/result.txt'),'utf8'),literal+'\n');
    assert.equal(f.approvals.length,1);assert.equal(f.approvals[0].requiresExplicitApproval,true);
    assert.match(f.approvals[0].detail,/rete disabilitata/);
    assert.match(f.approvals[0].detail,/Directory identity: [a-f0-9]{64}/);
    assert.equal(result.evidence[0].terminal?.cwd,path.join(f.root,'src'));
    assert.equal(result.evidence[0].terminal?.exitCode,0);
    assert.match(result.output,/Max address space\s+17179869184/);
    assert.match(result.output,/Max processes\s+256/);
    assert.deepEqual(result.changedFiles,['src/result.txt']);
    assert.ok(result.evidence.some(x=>x.patch?.path==='src/result.txt'));
    assert.equal((result.data as any).sandbox,COMMAND_SANDBOX);
});

for (const stage of ['before','after']) test(`an optional snapshot timeout ${stage} execution preserves the command receipt without replay`,linux,async t=>{
    const f=await fixture(t);
    await writeFile(path.join(f.root,'effects.txt'),'');
    let snapshots=0;
    const timeout=AbortSignal.timeout;
    t.mock.method(AbortSignal,'timeout',(ms:number)=>ms===1500 && ++snapshots===(stage==='before'?1:2)
        ? AbortSignal.abort(new DOMException('Snapshot expired','TimeoutError')) : timeout(ms));
    const result=await f.run({executable:'node',args:['-e','require("fs").appendFileSync("effects.txt","once")'],timeoutMs:10000});
    assert.equal(result.ok,true,result.output);
    assert.equal(result.evidence[0].terminal?.exitCode,0);
    assert.equal((result.data as any).fileChangesUnavailable,true);
    assert.equal(result.changedFiles,undefined);
    assert.equal(await readFile(path.join(f.root,'effects.txt'),'utf8'),'once');
    assert.equal(snapshots,stage==='before'?1:2);
});

test('sandbox hides sibling workspaces, credentials, hard links and host descriptors and denies host networking',linux,async t=>{
    const f=await fixture(t),sibling=f.root+'-private';
    await mkdir(sibling);t.after(()=>rm(sibling,{recursive:true,force:true}));
    await writeFile(path.join(sibling,'outside.txt'),'outside-private');
    await writeFile(path.join(f.root,'.env'),'inside-private');
    await link(path.join(sibling,'outside.txt'),path.join(f.root,'hard.txt'));
    await symlink(sibling,path.join(f.root,'external'));
    let requests=0;const server=createServer((_req,res)=>{requests++;res.end('host-network');});
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
    const port=(server.address() as {port:number}).port;
    const program=`const f=require('fs');for(const p of ${JSON.stringify([path.join(sibling,'outside.txt'),'.env','hard.txt','external/outside.txt'])}){try{console.log('bytes:'+f.readFileSync(p,'utf8'))}catch{console.log('unavailable')}}
      const descriptors=f.readdirSync('/proc/self/fd').flatMap(x=>{try{return[f.readlinkSync('/proc/self/fd/'+x)]}catch{return[]}});console.log(JSON.stringify(descriptors));
      require('http').get('http://127.0.0.1:${port}/',r=>{console.log('unexpected-network');r.resume()}).on('error',()=>console.log('network-disabled'));`;
    const result=await f.run({executable:'node',args:['-e',program],timeoutMs:5000});
    assert.equal(result.ok,true,result.output);
    assert.doesNotMatch(result.output,/inside-private|outside-private|host-network|unexpected-network/);
    assert.doesNotMatch(result.output,new RegExp(f.root.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
    assert.match(result.output,/network-disabled/);assert.equal(requests,0);
    assert.equal(await readFile(path.join(f.root,'.env'),'utf8'),'inside-private');
    assert.equal(await readFile(path.join(sibling,'outside.txt'),'utf8'),'outside-private');
});

test('a pnpm tree exposes verified internal links read-only, with separate terminal metadata',linux,async t=>{
    const f=await fixture(t);
    const project=path.join(f.root,'repo');
    const vendor=path.join(project,'vendor/local');
    const pkg=path.join(project,'node_modules/.pnpm/local@file/node_modules/local');
    await mkdir(pkg,{recursive:true});
    await mkdir(vendor,{recursive:true});
    await symlink(path.relative(path.join(project,'node_modules'),pkg),path.join(project,'node_modules/local'));
    await writeFile(path.join(vendor,'index.js'),'module.exports = 42;');
    await link(path.join(vendor,'index.js'),path.join(pkg,'index.js'));
    await writeFile(path.join(pkg,'index.d.ts'),'export declare const answer: number;');
    await link(path.join(pkg,'index.d.ts'),path.join(pkg,'index.esm.d.ts'));
    const program=`const fs=require('node:fs'),assert=require('node:assert/strict');
      assert.equal(require('local'),42);
      for (const p of ['vendor/local/index.js','node_modules/local/index.js','node_modules/local/index.d.ts','node_modules/local/index.esm.d.ts']) {
        assert.ok(fs.statSync(p).isFile()); assert.throws(()=>fs.writeFileSync(p,'oops'));}
      console.log(fs.readFileSync('node_modules/local/index.d.ts','utf8'));`;
    const result=await f.run({executable:'node',args:['-e',program],cwd:'repo'});
    assert.equal(result.ok,true,result.output);
    assert.equal(result.output,'export declare const answer: number;\n');
    assert.equal(await readFile(path.join(vendor,'index.js'),'utf8'),'module.exports = 42;');
    assert.match(f.approvals[0]!.detail,/4 da verificare/);
    assert.deepEqual(workspaceActionResult('run_command',result).terminal?.dependencyLinks,{readOnly:4,masked:0});
    assert.deepEqual(recoveryFeedback('run_command',result,false).sandboxView?.dependencyLinks,{readOnly:4,masked:0});
});

test('dependency links cannot alias a credential, another project or an unaccounted path added after approval',linux,async t=>{
    const f=await fixture(t),sibling=f.root+'-private';
    await mkdir(sibling);t.after(()=>rm(sibling,{recursive:true,force:true}));
    const pkg=path.join(f.root,'repo/node_modules');
    const other=path.join(f.root,'other/node_modules');
    await mkdir(pkg,{recursive:true});await mkdir(other,{recursive:true});
    for (const [name,alias] of [['secret',path.join(f.root,'repo/.env')],['other',path.join(other,'a')],['external',path.join(sibling,'file')]]) {
        await writeFile(alias,'private');
        await link(alias,path.join(pkg,name));
    }
    await writeFile(path.join(pkg,'a'),'private');
    await link(path.join(pkg,'a'),path.join(pkg,'b'));
    const result=await f.run({executable:'node',cwd:'repo',args:['-e',`
        const f=require('fs');for (const name of ['secret','other','external','a','b']) {
            try { console.log(f.readFileSync('node_modules/'+name,'utf8')); } catch {} }
        console.log('done');`]},async approval=>{
            assert.match(approval.detail,/2 da verificare/);
            await link(path.join(pkg,'a'),path.join(sibling,'new'));
            return true;
        });
    assert.equal(result.ok,true,result.output);
    assert.equal(result.output.trim(),'done');
    const feedback=recoveryFeedback('run_command',result,false);
    assert.deepEqual(feedback.sandboxView?.dependencyLinks,{readOnly:0,masked:6});
    assert.match(feedback.instruction!,/copied dependencies/);
    assert.doesNotMatch(JSON.stringify(feedback),/\.env|private/);
});

test('a pipeline receipt keeps literal output and warns the agent when the last stage can mask a failed check',linux,async t=>{
    const f=await fixture(t);
    const pipeline='(echo "build failed"; exit 2) | tail -1';
    const observed=await f.run({executable:'bash',args:['-c',pipeline]});
    assert.equal(observed.exitCode,0);
    assert.equal(observed.output,'build failed\n');
    assert.match(recoveryFeedback('run_command',observed,false).instruction!,/pipefail/);
    const checked=await f.run({executable:'bash',args:['-c','set -o pipefail; '+pipeline]});
    assert.equal(checked.exitCode,2);
    assert.equal(checked.output,observed.output);
    assert.doesNotMatch(recoveryFeedback('run_command',checked,false).instruction!,/pipefail/);
});

test('a denied proposed command performs no write and grants never substitute for explicit approval',linux,async t=>{
    const f=await fixture(t);
    const result=await f.run({executable:'node',args:['-e','require("fs").writeFileSync("denied.txt","bad")']},async approval=>{
        assert.equal(approval.requiresExplicitApproval,true);return false;
    });
    assert.equal(result.denied,true);assert.equal(result.evidence.length,0);
    assert.match(result.output,/Comando proposto non eseguito/);
    await assert.rejects(stat(path.join(f.root,'denied.txt')),{code:'ENOENT'});
});

test('sandbox lookup failure is a preflight observation, without approval, terminal or side effects',linux,async t=>{
    const f=await fixture(t);
    const result=await f.run({executable:'./yed1z-absent',args:[]});
    assert.equal(result.ok,false);
    assert.equal(result.denied,undefined);
    assert.equal(result.exitCode,undefined);
    assert.deepEqual(result.data,{notStarted:true,reason:'executable_unavailable'});
    assert.deepEqual(result.evidence,[]);
    assert.match(result.output,/Comando non avviato/);
    assert.equal(f.approvals.length,0);
});

test('cwd replacement or revocation during approval prevents process dispatch',linux,async t=>{
    const f=await fixture(t);await mkdir(path.join(f.root,'cwd'));
    await assert.rejects(f.run({executable:'node',args:['-e','require("fs").writeFileSync("must-not-exist","bad")'],cwd:'cwd'},async()=>{
        await rename(path.join(f.root,'cwd'),path.join(f.root,'previous'));await mkdir(path.join(f.root,'cwd'));return true;
    }),{code:'WORKSPACE_CHANGED'});
    await assert.rejects(stat(path.join(f.root,'cwd/must-not-exist')),{code:'ENOENT'});
    await assert.rejects(stat(path.join(f.root,'previous/must-not-exist')),{code:'ENOENT'});
    let revoked=false;
    await assert.rejects(execute({target:f.target,operation:{kind:'process',executable:'node',args:['-e','console.log("never")']},
        signal:AbortSignal.timeout(5000),approve:async()=>{revoked=true;return true;},assertWritable:async()=>{assert.equal(revoked,false,'permission revoked');}}),/permission revoked/);
});

test('failure preserves actual file changes; output remains bounded',linux,async t=>{
    const f=await fixture(t);
    const result=await f.run({executable:'node',args:['-e','require("fs").writeFileSync("partial.txt","observed");console.log("x".repeat(150000));process.exitCode=2'],timeoutMs:10000});
    assert.equal(result.ok,false);assert.equal(result.exitCode,2);assert.equal(result.evidence[0].truncated,true);
    assert.ok(result.output.length<=96000);assert.deepEqual(result.changedFiles,['partial.txt']);
    assert.equal((result.data as any).fileChangesUnavailable,undefined);
    assert.ok(result.evidence.some(x=>x.patch?.path==='partial.txt'));
});

test('an explicitly proposed shell and installed npm can run workspace scripts with dependencies in the sandbox',linux,async t=>{
    const f=await fixture(t);
    const shell=await f.run({executable:'/bin/sh',args:['-c','printf "%s\\n" "$1" > shell.txt','fixture','literal argument'],timeoutMs:5000});
    assert.equal(shell.ok,true,shell.output);assert.equal(await readFile(path.join(f.root,'shell.txt'),'utf8'),'literal argument\n');
    await mkdir(path.join(f.root,'node_modules/fixture'),{recursive:true});
    await writeFile(path.join(f.root,'node_modules/fixture/index.js'),'module.exports = "dependency-ok";');
    await writeFile(path.join(f.root,'verify.cjs'),'require("fs").writeFileSync("npm-proof.txt",require("fixture"));');
    await writeFile(path.join(f.root,'package.json'),JSON.stringify({scripts:{test:'node verify.cjs'}}));
    const npm=await f.run({executable:path.join(path.dirname(process.execPath),'npm'),args:['test','--ignore-scripts=false'],timeoutMs:10000});
    assert.equal(npm.ok,true,npm.output);assert.equal(await readFile(path.join(f.root,'npm-proof.txt'),'utf8'),'dependency-ok');
    assert.ok(npm.changedFiles?.includes('npm-proof.txt'));
});

test('a command can run from a home-like root with thousands of bytes of protected mount paths',linux,async t=>{
    const f=await fixture(t);
    const entries = Array.from({length: 850}, (_, index) => '.env.'+String(index).padStart(4,'0')+'.'+ 'x'.repeat(77));
    for (const entry of entries) await writeFile(path.join(f.root,entry),'sentinel');
    await writeFile(path.join(f.root,'root-script.sh'),'test ! -s "$1" && printf "%s" "root-script-ok" > proof.txt');
    const result = await execute({
        target:f.target, workspace:'.', signal:AbortSignal.timeout(24000),
        operation:{kind:'process',executable:'/usr/bin/bash',args:['root-script.sh',entries.at(-1)!],timeoutMs:18000},
        approve:async approval=>approval.requiresExplicitApproval === true,
        recordProcess:()=>{},
    });
    assert.equal(result.ok,true,result.output);
    assert.equal(await readFile(path.join(f.root,'proof.txt'),'utf8'),'root-script-ok');
    assert.equal(await readFile(path.join(f.root,entries.at(-1)!),'utf8'),'sentinel');
});

test('timeout and cancellation stop the sandbox and its descendant process without claiming success',linux,async t=>{
    const f=await fixture(t);
    const timed=await f.run({executable:'node',args:['-e','setInterval(()=>{},1000);'],timeoutMs:100});
    assert.equal(timed.ok,false);assert.equal(timed.evidence[0].timedOut,true);
    assert.equal((timed.data as any).fileChangesUnavailable,true);
    const child='const f=require("fs");setInterval(()=>f.appendFileSync("ticks.txt","x"),10)';
    const cancel=new AbortController();t.after(()=>cancel.abort());
    const pending=f.run({executable:'node',args:['-e',`require('child_process').spawn(process.execPath,['-e',${JSON.stringify(child)}],{stdio:'inherit'});setInterval(()=>{},1000);`],timeoutMs:10000},async()=>true,AbortSignal.any([cancel.signal,AbortSignal.timeout(12000)]));
    const deadline=Date.now()+8000;
    while(!await stat(path.join(f.root,'ticks.txt')).catch(()=>undefined)){assert.ok(Date.now()<deadline,'descendant started');await delay(20);}
    cancel.abort();const result=await pending;
    assert.equal(result.ok,false);assert.equal(result.evidence[0].cancelled,true);
    const before=await readFile(path.join(f.root,'ticks.txt'),'utf8');await delay(600);
    assert.equal(await readFile(path.join(f.root,'ticks.txt'),'utf8'),before);
});

test('editor jobs expose filename search and use the exact approval digest for sandbox commands',linux,async t=>{
    const f=await fixture(t);await mkdir(path.join(f.root,'nested'));await writeFile(path.join(f.root,'nested/needle.txt'),'editor');
    const mount:EditorMount={...await selectedDirectory(f.root),platform:'linux',host:'fixture',device:'a'.repeat(64),keyDigest:'b'.repeat(64),commandSandbox:COMMAND_SANDBOX};
    const base={id:'job',expiresAt:Date.now()+15000};
    const found=await executeEditorJob(mount,'project',{...base,operation:{kind:'scan-workbench',query:'needle',path:'nested'}},AbortSignal.timeout(5000),async()=>assert.fail('read only'));
    assert.ok('result' in found && found.result.ok);assert.match('result' in found?found.result.output:'',/needle.txt/);
    const operation={kind:'process' as const,executable:'node',args:['-e','require("fs").writeFileSync("editor.txt","approved")'],timeoutMs:5000};
    const proposed=await executeEditorJob(mount,'project',{...base,operation},AbortSignal.timeout(7000),async()=>assert.fail('not approved'));
    assert.ok('approval' in proposed && proposed.approval?.requiresExplicitApproval);
    const denied=await executeEditorJob(mount,'project',{...base,operation,approvalDigest:'0'.repeat(64)},AbortSignal.timeout(7000),async()=>assert.fail('wrong digest'));
    assert.ok('result' in denied && denied.result.denied);
    let confirms=0;
    const result=await executeEditorJob(mount,'project',{...base,operation,approvalDigest:('approval' in proposed?proposed.approval?.digest:undefined)},AbortSignal.timeout(7000),async()=>{confirms++;});
    assert.ok('result' in result && result.result.ok,JSON.stringify(result));assert.equal(confirms,1);
    assert.equal(await readFile(path.join(f.root,'editor.txt'),'utf8'),'approved');
    const unsupported=await executeEditorJob({...mount,commandSandbox:undefined},'project',{...base,operation},AbortSignal.timeout(5000),async()=>assert.fail('no boundary'));
    assert.ok('error' in unsupported);
});

test('SSH negotiated process execution keeps a durable once-only receipt and the real cwd',linux,async t=>{
    const f=await fixture(t),state=f.root+'-journal';t.after(()=>rm(state,{recursive:true,force:true}));
    f.target.runnerStateDirectory=state;
    const config=path.join(f.root,'runner.json');await writeFile(config,JSON.stringify({targets:[f.target]}));
    const runner=path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts');
    await writeFile(path.join(f.root,'ssh'),'#!/bin/sh\nexec '+[process.execPath,runner,'--config',config,'--target',f.target.id].map(quoteRemote).join(' ')+'\n',{mode:0o700});
    const oldPath=process.env.PATH;process.env.PATH=f.root+path.delimiter+(oldPath??'');
    t.after(()=>{process.env.PATH=oldPath;});
    const request={target:{...f.target,kind:'ssh' as const,sshHost:'fixture'},operationId:'controlled-once',signal:AbortSignal.timeout(10000),
        operation:{kind:'process' as const,executable:'node',args:['-e','require("fs").appendFileSync("once.txt","once\\n");console.log(process.cwd())'],timeoutMs:5000},
        approve:async(a:ExecutionApproval)=>{assert.equal(a.requiresExplicitApproval,true);return true;}};
    assert.equal((await getCommandCapability(request.target,request.signal)).commandSandbox,COMMAND_SANDBOX);
    // The unavailable program is detected after SSH admission but before
    // approval. Its receipt must not quarantine the next independent command.
    const missing=await execute({...request,operationId:'missing-program',operation:{kind:'process',executable:'./yed1z-absent',args:[]},
        approve:async()=>assert.fail('no executable to approve')});
    assert.equal(missing.ok,false);
    assert.deepEqual(missing.data,{notStarted:true,reason:'executable_unavailable'});
    const before=await execute({...request,operation:{kind:'receipt',operationId:'missing-program'}});
    assert.equal((before.data as any).state,'failed');
    assert.deepEqual((before.data as any).processes,[]);
    const first=await execute(request);assert.equal(first.ok,true,first.output);assert.equal(first.evidence[0].terminal?.cwd,f.root);
    const second=await execute({...request,approve:async()=>assert.fail('completed receipt is not reapproved')});assert.equal(second.ok,true,second.output);
    assert.equal(await readFile(path.join(f.root,'once.txt'),'utf8'),'once\n');
    const receipt=await execute({...request,operation:{kind:'receipt',operationId:request.operationId}});
    assert.equal((receipt.data as any).state,'succeeded');assert.ok((receipt.data as any).processes.length>0);
});

async function editorChannel(t:test.TestContext) {
    const f=await fixture(t),state=f.root+'-state';const store=new Store(state);t.after(()=>{store.close();return rm(state,{recursive:true,force:true});});
    const {user}=store.createUser('Operator','operator');
    const key='a'.repeat(64),session='b'.repeat(32);
    const mount:EditorMount={...await selectedDirectory(f.root),platform:'linux',host:'fixture',device:'c'.repeat(64),keyDigest:sha256(key)};
    const project={id:'project',ownerId:user.id} as Project;
    const editor=new EditorWorkspaces(store);editor.bind(project,mount);store.put('project',project);
    return {f,store,user,key,session,mount,project,editor};
}

test('editor channel accepts only a clean unavailable-executable response at preparation',linux,async t=>{
    const {user,key,session,mount,project,editor}=await editorChannel(t);
    const nativeShell=await editorNativeShell();assert.ok(nativeShell);
    const signal=AbortSignal.timeout(6000),auth={key,session,nativeShell};
    await editor.poll(user,project.id,{...auth,wait:false},signal);
    const target=editor.target(project,session)!;
    for (const [index,extra] of [{},{changedFiles:['injected']},{exitCode:0},{evidence:[{}]}].entries()) {
        const run=executeTool({name:'run_command',arguments:{executable:'./yed1z-absent',args:[]}},
            {target,signal,operationId:'missing-'+index,approve:async()=>assert.fail('proposal cannot start')},false,true,false,true,true);
        const job=await editor.poll(user,project.id,auth,signal);
        assert.ok(job && !job.approvalDigest);
        const value=await executeEditorJob({...mount,nativeShell},project.id,job,signal,async()=>assert.fail('preparation only'));
        const rejected=index>0 ? assert.rejects(run,{code:'EDITOR_APPROVAL'}) : undefined;
        assert.ok('result' in value && !value.approval);
        editor.complete(user,project.id,{...auth,jobId:job.id,value:{result:{...value.result,...extra}}});
        if (rejected) await rejected;
        else assert.deepEqual((await run).data,{notStarted:true,reason:'executable_unavailable'});
    }
    editor.revoke(project.id);
});

test('editor native command never dispatches when a new poll loses the shell during approval',linux,async t=>{
    const {user,key,session,mount,project,editor}=await editorChannel(t);
    const nativeShell=await editorNativeShell();assert.ok(nativeShell);
    const signal=AbortSignal.timeout(5000),auth={key,session,nativeShell};
    await editor.poll(user,project.id,{...auth,wait:false},signal);
    const target=editor.target(project,session)!;
    assert.equal(target.editorShell,nativeShell);
    let decisions=0;
    const run=executeTool({name:'run_command',arguments:{executable:nativeShell,args:['-c','pwd']}},
        {target,signal,operationId:'native-once',approve:async approval=>{
            assert.equal(approval.requiresExplicitApproval,true);
            decisions++;
            assert.equal(await editor.poll(user,project.id,{key,session,wait:false},signal),null);
            return true;
        }},false,true,false,true,true);
    const rejected=assert.rejects(run,{code:'COMMAND_SANDBOX_UNAVAILABLE'});
    const job=await editor.poll(user,project.id,auth,signal);
    assert.ok(job && !job.approvalDigest);
    const value=await executeEditorJob({...mount,nativeShell},project.id,job,signal,async()=>assert.fail('preparation only'));
    editor.complete(user,project.id,{...auth,jobId:job.id,value});
    await rejected;
    assert.equal(decisions,1);
    assert.equal(editor.target(project,session)?.editorShell,undefined);
    assert.equal(await editor.poll(user,project.id,{...auth,wait:false},signal),null);
    editor.revoke(project.id);
});

async function nativeConsentJob(t:test.TestContext) {
    const {user,key,session,mount,project,editor}=await editorChannel(t);
    const nativeShell=await editorNativeShell();assert.ok(nativeShell);
    const signal=AbortSignal.timeout(6000),auth={key,session,nativeShell};
    await editor.poll(user,project.id,{...auth,wait:false},signal);
    const target=editor.target(project,session)!;
    const result=executeTool({name:'run_command',arguments:{executable:nativeShell,args:['-c','pwd'],timeoutMs:1000}},
        {target,signal,operationId:'native-wait',approve:async()=>true,
            assertWritable:async()=>{editor.scope(user,project,session);}},false,true,false,true,true);
    const proposed=await editor.poll(user,project.id,auth,signal);assert.ok(proposed);
    assert.equal(proposed.consentMs,undefined);
    const value=await executeEditorJob({...mount,nativeShell},project.id,proposed,signal,async()=>assert.fail('preparation only'));
    editor.complete(user,project.id,{...auth,jobId:proposed.id,value});
    const approved=await editor.poll(user,project.id,auth,signal);assert.ok(approved?.approvalDigest);
    assert.equal(approved.consentMs,EDITOR_NATIVE_CONSENT_MS);
    const claim={...auth,jobId:approved.id};
    const waiting={...claim,heartbeat:true,awaitingConsent:true};
    const process={kind:'process',targetId:target.id,operationId:approved.operationId,workspace:'.',terminal:{command:'pwd',cwd:mount.path}};
    const complete=(overrides:Record<string,unknown>={})=>editor.complete(user,project.id,
        {...claim,value:{result:{ok:true,output:mount.path,evidence:[{...process,...overrides}]}}});
    return {user,session,mount,project,editor,nativeShell,signal,auth,result,proposed,approved,claim,waiting,complete};
}

test('an editor cannot replace an approved or confirmed operation with a preparation lookup failure',linux,async t=>{
    for (const confirmed of [false,true]) {
        const {user,project,editor,result,claim}=await nativeConsentJob(t);
        if (confirmed) await editor.confirm(user,project.id,claim);
        const rejected=assert.rejects(result,{code:confirmed ? 'REMOTE_UNCERTAIN' : 'EDITOR_COMMAND_NOT_STARTED'});
        editor.complete(user,project.id,{...claim,value:{result:unavailableExecutable()}});
        await rejected;
        editor.revoke(project.id);
    }
});

test('editor confirmation after reading a native prompt refreshes only the matching unexpired session',linux,async t=>{
    const {user,session,mount,project,editor,nativeShell,signal,auth,result,proposed,approved}=await nativeConsentJob(t);
    const later=Date.now()+25_000;
    t.mock.method(Date,'now',()=>later);
    await assert.rejects(editor.confirm(user,project.id,{...auth,jobId:proposed.id}),{code:'EDITOR_JOB'});
    assert.throws(()=>editor.scope(user,project,session),{code:'EDITOR_OFFLINE'});
    const receipt=await executeEditorJob({...mount,nativeShell},project.id,approved,signal,()=>
        editor.confirm(user,project.id,{...auth,jobId:approved.id}));
    editor.complete(user,project.id,{...auth,jobId:approved.id,value:receipt});
    assert.equal((await result).ok,true);
    editor.revoke(project.id);
});

test('editor native consent heartbeat keeps the session alive without authorizing a process receipt',linux,async t=>{
    const {user,session,project,editor,result,proposed,claim,waiting,complete}=await nativeConsentJob(t);
    const later=Date.now()+25_000;
    t.mock.method(Date,'now',()=>later);
    await assert.rejects(editor.confirm(user,project.id,{...waiting,jobId:proposed.id}),{code:'EDITOR_JOB'});
    await assert.rejects(editor.confirm(user,project.id,{...waiting,heartbeat:false}),{code:'EDITOR_JOB'});
    assert.throws(()=>editor.scope(user,project,session),{code:'EDITOR_OFFLINE'});
    await editor.confirm(user,project.id,waiting);
    editor.scope(user,project,session);
    await assert.rejects(editor.confirm(user,project.id,{...claim,heartbeat:true}),{code:'EDITOR_JOB'});
    const rejected=assert.rejects(result,{code:'EDITOR_COMMAND_NOT_STARTED'});
    complete();
    await rejected;
    await assert.rejects(editor.confirm(user,project.id,waiting),{code:'EDITOR_JOB'});
    editor.revoke(project.id);
});

test('editor native consent heartbeat never extends the decision deadline or blocks the next poll',linux,async t=>{
    t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
    const {user,project,editor,result,claim,waiting,auth,signal}=await nativeConsentJob(t);
    t.mock.timers.tick(EDITOR_NATIVE_CONSENT_MS-1);
    await editor.confirm(user,project.id,waiting);
    const rejected=assert.rejects(result,{code:'EDITOR_COMMAND_NOT_STARTED'});
    // The timer callback may still be queued when the editor replies.
    t.mock.timers.setTime(Date.now()+1);
    await assert.rejects(editor.confirm(user,project.id,claim),{code:'EDITOR_JOB'});
    await assert.rejects(editor.confirm(user,project.id,waiting),{code:'EDITOR_JOB'});
    t.mock.timers.tick(1);
    await rejected;
    assert.equal(await editor.poll(user,project.id,{...auth,wait:false},signal),null);
    editor.revoke(project.id);
});

test('editor native confirmation starts a separate execution deadline and rejects stale consent pulses',linux,async t=>{
    t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});
    const {user,project,editor,result,claim,waiting,approved}=await nativeConsentJob(t);
    t.mock.timers.tick(EDITOR_NATIVE_CONSENT_MS-1);
    await editor.confirm(user,project.id,claim);
    t.mock.timers.tick(2);
    await assert.rejects(editor.confirm(user,project.id,waiting),{code:'EDITOR_JOB'});
    await editor.confirm(user,project.id,{...claim,heartbeat:true});
    const rejected=assert.rejects(result,{code:'REMOTE_UNCERTAIN'});
    t.mock.timers.tick(approved.expiresAt-Date.now()+1);
    await rejected;
    editor.revoke(project.id);
});

test('editor native confirmation requires a terminal receipt for the approved operation',linux,async t=>{
    for (const mismatch of [{operationId:'different'},{targetId:'other'},{workspace:'nested'},{terminal:undefined}]) {
        const {user,project,editor,result,claim,complete}=await nativeConsentJob(t);
        await editor.confirm(user,project.id,claim);
        const rejected=assert.rejects(result,{code:'REMOTE_UNCERTAIN'});
        complete(mismatch);
        await rejected;
        editor.revoke(project.id);
    }
});

test('editor channel requires a negotiated sandbox, rechecks heartbeat authority and marks a lost approved process uncertain',linux,async t=>{
    const {f,store,user,key,session,mount,project,editor}=await editorChannel(t);
    const auth={key,session,commandSandbox:COMMAND_SANDBOX,filenameSearch:true};
    await editor.poll(user,project.id,{key,session,wait:false},AbortSignal.timeout(1000));
    assert.equal(editor.target(project,session)?.commandSandbox,undefined);
    assert.equal(toolDefinitions(editor.target(project,session)!,true,true,false,true).some(tool=>tool.name==='find_files'),false);
    await editor.poll(user,project.id,{...auth,wait:false},AbortSignal.timeout(1000));
    const target=editor.target(project,session)!;assert.equal(target.commandSandbox,COMMAND_SANDBOX);
    assert.equal(toolDefinitions(target,true,true,false,true).some(tool=>tool.name==='find_files'),true);
    await mkdir(path.join(f.root,'nested'));await writeFile(path.join(f.root,'nested/filename-proof.txt'),'proof');
    const search=executeTool({name:'find_files',arguments:{query:'filename-proof',directory:'nested'}},{target,signal:AbortSignal.timeout(5000),approve:async()=>assert.fail('read only')},true,true,false,true);
    const searchJob=await editor.poll(user,project.id,auth,AbortSignal.timeout(2000));assert.ok(searchJob);
    const searchResult=await executeEditorJob(mount,project.id,searchJob,AbortSignal.timeout(3000),async()=>assert.fail('read only'));
    editor.complete(user,project.id,{...auth,jobId:searchJob.id,value:searchResult});
    assert.match((await search).output,/filename-proof.txt/);
    const execution=new AbortController();let checks=0;
    const completed=executeTool({name:'run_command',arguments:{executable:'node',args:['-e','console.log("prepared")'],timeoutMs:1000}},
        {target,signal:execution.signal,operationId:'editor-once',approve:async a=>{assert.equal(a.requiresExplicitApproval,true);return true;},assertWritable:async()=>{checks++;}},false,true,false,true,true);
    const rejected=assert.rejects(completed,{code:'REMOTE_UNCERTAIN'});
    const first=await editor.poll(user,project.id,auth,AbortSignal.timeout(2000));assert.ok(first);
    const prepared=await executeEditorJob({...mount,commandSandbox:COMMAND_SANDBOX},project.id,first,AbortSignal.timeout(5000),async()=>assert.fail('preparation only'));
    editor.complete(user,project.id,{...auth,jobId:first.id,value:prepared});
    const second=await editor.poll(user,project.id,auth,AbortSignal.timeout(2000));assert.ok(second?.approvalDigest);
    await editor.confirm(user,project.id,{...auth,jobId:second.id});
    const before=checks;await editor.confirm(user,project.id,{...auth,jobId:second.id,heartbeat:true});assert.ok(checks>before);
    store.put('user',{...user,role:'member'});
    await assert.rejects(editor.confirm(user,project.id,{...auth,jobId:second.id,heartbeat:true}),{code:'EDITOR_ACCESS'});
    execution.abort(new Error('Current authority revoked'));await rejected;
    editor.revoke(project.id);
});

test('editor reads negotiate concurrency, return in reverse order and revoke together',linux,async t=>{
    const {user,key,session,project,editor}=await editorChannel(t);
    const auth={key,session,parallelReads:true};
    const signal=AbortSignal.timeout(6000);
    await editor.poll(user,project.id,{...auth,wait:false},signal);
    const target=editor.target(project,session)!;
    const read=(name:string)=>executeTool({name:'read_file',arguments:{path:name}},
        {target,signal,approve:async()=>assert.fail('read only')},true,true,false,true);
    const both=Promise.all([read('alpha.txt'),read('beta.txt')]);
    const one=await editor.poll(user,project.id,auth,signal);
    const two=await editor.poll(user,project.id,auth,signal);
    assert.ok(one && two && one.id!==two.id);
    for(const job of [two,one]){
        assert.ok(job.operation.kind==='read');
        const input={...auth,jobId:job.id,value:{result:{ok:true,output:job.operation.path,evidence:[]}}};
        editor.complete(user,project.id,input);
        assert.throws(()=>editor.complete(user,project.id,input),{code:'EDITOR_JOB'});
    }
    assert.deepEqual((await both).map(result=>result.output),['alpha.txt','beta.txt']);
    const cancelled=Promise.allSettled([read('pending.txt'),read('other.txt')]);
    assert.ok(await editor.poll(user,project.id,auth,signal));
    assert.ok(await editor.poll(user,project.id,auth,signal));
    editor.revoke(project.id);
    for(const result of await cancelled) assert.ok(result.status==='rejected' && result.reason.code==='EDITOR_OFFLINE');
});
