import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { identifyWorktree, ensureWorktree } from '../src/execution/worktree.ts';
import { captureTaskCandidate, integrateTaskCandidate, prepareTaskWorktree } from '../src/execution/task-worktree.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import { id } from '../src/util.ts';
import { executeTool } from '../src/execution/index.ts';
import * as remote from '../src/orchestration/worktree-runtime.ts';

async function fixture(t:test.TestContext){
    const directory=await mkdtemp(path.join(os.tmpdir(),'yed1z-task-git-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const git=(args:string[],cwd=directory)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=Fixture','-c','user.email=fixture@localhost',...args],{cwd,encoding:'utf8'}).trim();
    git(['init','-q']);await writeFile(path.join(directory,'shared.txt'),'original\n');git(['add','.']);git(['commit','-qm','base']);
    const target:ExecutionTarget={id:'local',nodeId:'local',kind:'local',workspaceRoot:directory,commands:[],deployments:[]};
    const signal=AbortSignal.timeout(10000),runId=id('run');
    const common=await identifyWorktree(target,'.',runId,signal);await ensureWorktree(target,'.',common,runId,signal);common.state='active';
    return {directory,target,signal,runId,common,git};
}

test('overlapping isolated writers produce a controlled conflict without overwriting the common candidate',async t=>{
    const f=await fixture(t),aId=id('task'),bId=id('task');
    let a=await prepareTaskWorktree(f.target,'.',f.common,aId,f.signal),b=await prepareTaskWorktree(f.target,'.',f.common,bId,f.signal);
    await writeFile(path.join(f.directory,a.workspace,'shared.txt'),'alpha\n');
    await writeFile(path.join(f.directory,b.workspace,'shared.txt'),'beta\n');
    a=await captureTaskCandidate(f.target,a,f.signal);b=await captureTaskCandidate(f.target,b,f.signal);
    const first=await integrateTaskCandidate(f.target,f.common,a,aId,f.signal);
    assert.equal(first.state,'integrated');f.common.candidateCommit=first.integratedCommit;
    const conflict=await integrateTaskCandidate(f.target,f.common,b,bId,f.signal);
    assert.equal(conflict.state,'conflict');assert.match(conflict.detail,/shared\.txt/);
    assert.equal(f.git(['rev-parse','HEAD'],path.join(f.directory,f.common.workspace)),first.integratedCommit);
    assert.equal(await readFile(path.join(f.directory,f.common.workspace,'shared.txt'),'utf8'),'alpha\n');
    assert.equal(await readFile(path.join(f.directory,b.workspace,'shared.txt'),'utf8'),'beta\n');
    assert.equal(await readFile(path.join(f.directory,'shared.txt'),'utf8'),'original\n');
});

test('external common-head drift refuses integration before touching the common files',async t=>{
    const f=await fixture(t),taskId=id('task');
    let worker=await prepareTaskWorktree(f.target,'.',f.common,taskId,f.signal);
    await writeFile(path.join(f.directory,worker.workspace,'new.txt'),'from worker\n');
    worker=await captureTaskCandidate(f.target,worker,f.signal);
    const common=path.join(f.directory,f.common.workspace);
    f.git(['commit','--allow-empty','-qm','external'],common);
    const external=f.git(['rev-parse','HEAD'],common);
    await assert.rejects(integrateTaskCandidate(f.target,f.common,worker,taskId,f.signal),{code:'TASK_BASE_CHANGED'});
    assert.equal(f.git(['rev-parse','HEAD'],common),external);
    await assert.rejects(readFile(path.join(common,'new.txt')),{code:'ENOENT'});
});

test('source advancement and uncommitted common edits refuse new isolated writers',async t=>{
    const f=await fixture(t),common=path.join(f.directory,f.common.workspace);
    await writeFile(path.join(common,'shared.txt'),'unsaved user change\n');
    await assert.rejects(prepareTaskWorktree(f.target,'.',f.common,id('task'),f.signal),{code:'TASK_INTEGRATION_DIRTY'});
    await writeFile(path.join(common,'shared.txt'),'original\n');
    f.git(['commit','--allow-empty','-qm','new source base']);
    await assert.rejects(prepareTaskWorktree(f.target,'.',f.common,id('task'),f.signal),{code:'TASK_BASE_CHANGED'});
    assert.equal(await readFile(path.join(common,'shared.txt'),'utf8'),'original\n');
});

test('SSH runner isolates writers, integrates the candidate and provides symbol analysis',async t=>{
    const f=await fixture(t);
    const bin=await mkdtemp(path.join(os.tmpdir(),'yed1z-worktree-ssh-'));
    t.after(()=>rm(bin,{recursive:true,force:true}));
    const config=path.join(bin,'node.json');
    const target:ExecutionTarget={...f.target,id:'remote-writers',kind:'ssh',sshHost:'fixture',runnerStateDirectory:path.join(bin,'journal'),resourceMachineId:'ssh-fixture'};
    await writeFile(config,JSON.stringify({targets:[target]}));
    const runner=path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts');
    await writeFile(path.join(bin,'ssh'),`#!${process.execPath}\nconst child=require('node:child_process').spawn(${JSON.stringify(process.execPath)},${JSON.stringify([runner,'--config',config,'--target',target.id])},{stdio:'inherit'}); child.on('exit',code=>process.exit(code??1));\n`,{mode:0o700});
    const previousPath=process.env.PATH; process.env.PATH=bin+path.delimiter+previousPath;
    t.after(()=>{process.env.PATH=previousPath;});
    const signal=AbortSignal.timeout(20000),runId=id('run');
    const common=await remote.identifyWorktree(target,'.',runId,signal);
    await remote.ensureWorktree(target,'.',common,runId,signal,id('op'));
    common.state='active';
    const taskIds=[id('task'),id('task')];
    let first=await remote.prepareTaskWorktree(target,'.',common,taskIds[0],signal,id('op'));
    let second=await remote.prepareTaskWorktree(target,'.',common,taskIds[1],signal,id('op'));
    await writeFile(path.join(f.directory,first.workspace,'alpha.ts'),'export const alpha = 1;\n');
    await writeFile(path.join(f.directory,second.workspace,'beta.ts'),'export const beta = 2;\n');
    [first,second]=await Promise.all([
        remote.captureTaskCandidate(target,first,signal,id('op')),
        remote.captureTaskCandidate(target,second,signal,id('op'))
    ]);
    for (const [index,writer] of [first,second].entries()) {
        const receipt=await remote.integrateTaskCandidate(target,common,writer,taskIds[index],signal,id('op'));
        assert.equal(receipt.state,'integrated');
        common.candidateCommit=receipt.integratedCommit;
    }
    const candidate=await remote.createCandidate(target,common,runId,signal,id('op'));
    assert.deepEqual(candidate.files,['alpha.ts','beta.ts']);
    assert.equal(f.git(['rev-parse','HEAD']),common.baseCommit);
    const analysis=await executeTool({name:'query_typescript',arguments:{path:'alpha.ts',mode:'symbols'}},{target,workspace:common.workspace,signal,approve:async()=>false});
    assert.ok(analysis.ok,analysis.output);
    assert.match(analysis.output,/alpha/);
});
