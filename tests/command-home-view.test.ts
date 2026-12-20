import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { executeTool, toolDefinitions, type ExecutionApproval, type ExecutionTarget } from '../src/execution/index.ts';
import { recoveryFeedback } from '../src/orchestration/tool-recovery.ts';

const linux={skip:process.platform!=='linux'};

async function home(t:test.TestContext) {
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-home-view-'));
    const previous=process.env.HOME;
    t.after(async()=>{
        if (previous===undefined) delete process.env.HOME; else process.env.HOME=previous;
        await rm(root,{recursive:true,force:true});
    });
    process.env.HOME=root;
    assert.equal(homedir(),root);
    const target:ExecutionTarget={id:'fixture',kind:'local',nodeId:'fixture',workspaceRoot:root,commands:[],commandSandbox:'linux-bwrap-v1'};
    const approvals:ExecutionApproval[]=[];
    const run=(args:string[],cwd='.')=>executeTool({name:'run_command',arguments:{executable:'python3',args:['-B','-c',...args],cwd}},
        {target,signal:AbortSignal.timeout(25000),approve:async approval=>{approvals.push(approval);return true;}},false,false,false,false,true);
    return {root,approvals,run,target};
}

test('home command receipts flag masked paths and hidden host PIDs even on exit 0, separate paths give consistent readings',linux,async t=>{
    const {root,approvals,run,target}=await home(t);
    for (const dir of ['models/test','scripts','other','.ssh']) await mkdir(path.join(root,dir),{recursive:true});
    for (const file of ['models/test/weights.part','scripts/validate.py','other/opaque','scripts/.env','.ssh/private'])
        await writeFile(path.join(root,file),'proof');
    const description=toolDefinitions(target,false,false,false,false,true).find(tool=>tool.name==='run_command')!.description;
    assert.match(description,/separate path argument/);
    assert.match(description,/no host PIDs/);
    // The first slash follows more bytes than a filesystem component can hold.
    const program=`from pathlib import Path
# ${'x'.repeat(550)}
p=Path('models/test/weights.part')
print(p.is_file(), Path('scripts/validate.py').is_file(), Path('other/opaque').is_file())
print(Path('scripts/.env').is_file(),Path('.ssh/private').is_file())
print(Path('/proc/${process.pid}/cmdline').exists())`;
    const masked=await run([program]);
    assert.equal(masked.ok,true,masked.output);
    assert.equal(masked.output.trim(),'False False False\nFalse False\nFalse');
    const feedback=recoveryFeedback('run_command',masked,false);
    assert.deepEqual(feedback.sandboxView,{hostProcessesVisible:false,network:false,homeDirectories:[],maskedReferences:['models','other','scripts']});
    assert.match(feedback.instruction!,/Disregard negative results/);
    assert.doesNotMatch(JSON.stringify(feedback),/\.ssh/);
    const direct=await run([program,'models/test','scripts/validate.py','.ssh']);
    assert.equal(direct.ok,true,direct.output);
    assert.equal(direct.output.trim(),'True True False\nFalse False\nFalse');
    assert.match(approvals[1]!.detail,/home incluse: \["models","scripts"\]/);
    const detail=recoveryFeedback('run_command',direct,false);
    assert.deepEqual(detail.sandboxView,{hostProcessesVisible:false,network:false,homeDirectories:['models','scripts'],maskedReferences:['other']});
    const nested=await run(['from pathlib import Path; print(Path("weights.part").stat().st_size)'],'models/test');
    assert.equal(nested.ok,true,nested.output);
    assert.equal(nested.output.trim(),'5');
    assert.equal(approvals.length,3);
    assert.deepEqual(recoveryFeedback('run_command',{...direct,denied:true},false).sandboxView,undefined);
});

test('a large home project falls back to the requested nested cwd before approval, never admitting excluded siblings',linux,async t=>{
    const {root,approvals,run}=await home(t);
    const vendor=path.join(root,'project/vendor');
    await mkdir(vendor,{recursive:true});
    await mkdir(path.join(root,'project/bin'));
    await writeFile(path.join(root,'project/bin/binary'),'ok');
    await writeFile(path.join(vendor,'opaque'),'hidden');
    for (let i=0;i<4000;i+=100)
        await Promise.all(Array.from({length:100},(_,j)=>mkdir(path.join(vendor,String(i+j)))));
    const result=await run(['from pathlib import Path; print(Path("binary").read_text(),Path("../vendor/opaque").exists())'],'project/bin');
    assert.equal(result.ok,true,result.output);
    assert.equal(result.output.trim(),'ok False');
    assert.deepEqual(recoveryFeedback('run_command',result,false).sandboxView?.homeDirectories,['project/bin']);
    assert.equal(approvals.length,1);
    assert.match(approvals[0]!.detail,/home incluse: \["project\/bin"\]/);
    const broad=await run(['print("must not run")'],'project');
    assert.equal(broad.ok,false);
    assert.deepEqual(broad.data,{notStarted:true,reason:'workspace_limit'});
    assert.match(broad.output,/find_files/);
    assert.equal(recoveryFeedback('run_command',broad,false).notStarted,true);
    assert.equal(approvals.length,1);
});
