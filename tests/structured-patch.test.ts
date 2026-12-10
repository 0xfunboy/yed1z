import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { executeTool, toolDefinitions, type ExecutionRequest, type ExecutionTarget } from '../src/execution/index.ts';
import { sha256 } from '../src/execution/workspace.ts';

test('structured edits preserve bytes outside their original spans and recheck file identity at approval',async t=>{
    const workspaceRoot=await mkdtemp(path.join(os.tmpdir(),'yed1z-patch-'));
    t.after(()=>rm(workspaceRoot,{force:true,recursive:true}));
    const target:ExecutionTarget={id:'fixture',nodeId:'test',kind:'local',workspaceRoot,commands:[]};
    const request:Omit<ExecutionRequest,'operation'>={target,signal:new AbortController().signal,approve:async()=>true};
    const file=path.join(workspaceRoot,'source.ts'),before='\ufeffconst x=1;\r\n\r\nconst y=2;\r\n';
    await writeFile(file,before);
    const call={name:'apply_patch',arguments:{path:'source.ts',expectedSha256:sha256(before),edits:[{before:'y=2',after:'y=3'},{before:'x=1',after:'x=2'}]}};
    assert.ok(toolDefinitions(target).some(tool=>tool.name===call.name));
    assert.ok(!toolDefinitions(target,true).some(tool=>tool.name===call.name));
    await assert.rejects(executeTool(call,request,true),/unavailable/);
    assert.equal((await executeTool(call,{...request,approve:async()=>false})).denied,true);
    assert.equal(await readFile(file,'utf8'),before);
    for(const edits of [[{before:'const',after:'bad'}],[{before:'not found',after:'bad'}],[{before:'const x=1',after:'a'},{before:'x=1',after:'b'}]]){
        await assert.rejects(executeTool({...call,arguments:{...call.arguments,edits}},request),/match|overlap/);
        assert.equal(await readFile(file,'utf8'),before);
    }
    const changed=await executeTool(call,request);
    assert.deepEqual(changed.changedFiles,['source.ts']);
    const after='\ufeffconst x=2;\r\n\r\nconst y=3;\r\n';
    assert.equal(await readFile(file,'utf8'),after);
    await assert.rejects(executeTool(call,request),/hash/i);
    await writeFile(file,before);
    await assert.rejects(executeTool(call,{...request,approve:async()=>{await writeFile(file,'newer');return true;}}),/changed/i);
    assert.equal(await readFile(file,'utf8'),'newer');
});

test('write receipts preserve separate hunks for distant edits and insertion offsets', async () => {
    const {writePatch} = await import('../src/execution/write-patch.ts');
    const before = Array.from({length:25}, (_,i) => 'line ' + i);
    const after = ['first', ...before];
    after[21] = 'updated';
    const patch = writePatch('src/a.ts',before.join('\n')+'\n',after.join('\n')+'\n');
    assert.equal(patch.truncated,false);
    assert.deepEqual(patch.text.match(/^@@.*$/gm), ['@@ -1,3 +1,4 @@','@@ -18,7 +19,7 @@']);
    assert.equal(patch.text.includes('-line 11'),false);
    assert.match(patch.text,/-line 20\n\+updated/);
});
