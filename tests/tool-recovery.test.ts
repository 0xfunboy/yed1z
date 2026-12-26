import test from 'node:test';
import assert from 'node:assert/strict';
import { executableUnavailable, needsInstallationApproval, quarantineFeedback, recoveryFeedback } from '../src/orchestration/tool-recovery.ts';
import { AppError } from '../src/util.ts';

test('workspace quarantine directs the model to independent reads offered for this turn',()=>{
    const tools=[{name:'read_file'},{name:'write_file'},{name:'inspect_file'},{name:'run_command'}];
    const code='RESOURCE_QUARANTINED';
    const feedback=quarantineFeedback(new AppError(409,code,'private detail'),tools);
    assert.equal(feedback?.code,code);
    assert.match(feedback!.instruction,/overlapping workspace/);
    assert.match(feedback!.instruction,/Do not retry commands/);
    assert.match(feedback!.instruction,/read_file, inspect_file/);
    assert.match(feedback!.instruction,/cannot show archive contents/);
    assert.doesNotMatch(feedback!.instruction,/private detail|find_files|write_file|run_command/);
    const remote=Object.assign(new Error('runner rejection'),{code,effectDispatched:false});
    assert.deepEqual(quarantineFeedback(remote,tools),feedback);
    assert.doesNotMatch(quarantineFeedback(remote,[])!.instruction,/read_file|inspect_file|Available read tools/);
});

test('terminal output and ambiguous dispatch cannot claim a quarantine rejection',()=>{
    const code='RESOURCE_QUARANTINED';
    const result={ok:false,evidence:[],output:code,data:{code,effectDispatched:false},exitCode:1};
    assert.equal(quarantineFeedback(result.data,[]),undefined);
    assert.equal(quarantineFeedback(new Error(code),[]),undefined);
    assert.equal(quarantineFeedback(Object.assign(new Error(),{code,effectDispatched:true}),[]),undefined);
    assert.equal(quarantineFeedback(new AppError(409,'REMOTE_UNCERTAIN',code),[]),undefined);
    assert.doesNotMatch(JSON.stringify(recoveryFeedback('run_command',result,false,true)),/reconciliation|quarantine/i);
});

test('common system dependency proposals request consent without changing normal project commands',()=>{
    for (const [executable,...args] of [
        ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe','-NoProfile','-Command','winget install Example.Tool'],
        ['bash','-c','npm install -g tool'],['env','pnpm','add','--global','tool'],
        ['rg','--pre','npm install -g tool','pattern'],['pwsh','-c','Install-Module Tool'],['msiexec.exe','/i','setup.msi'],['C:\\tools\\scoop','install','editor'],
        ['apt-get','--no-install-recommends','install','tool'],['/usr/bin/bash','-c','sudo apt install tool'],
        ['/bin/zsh','-lc','/opt/homebrew/bin/brew install tool'],['npm','install','-g','tool'],['pipx','install','tool'],
    ]) assert.ok(needsInstallationApproval({executable,args}),executable);
    for(const [executable,...args] of [
        ['git','-C','repo','grep','-n','npm install -g tool','--','README.md'],
        ['rg','--fixed-strings','pnpm add --global tool'],['grep','-n','yarn global add --global test'],
        ['winget','--version'],['git','status'],['brew','list'],['npm','ci'],['npm','install'],
        ['echo','brew install foo'],['apt-cache','show','tool'],['bash','-c','pnpm install --frozen-lockfile']
    ]) assert.equal(needsInstallationApproval({executable,args}),false,executable);
});

test('exit codes and process output cannot certify a missing executable or authorize an install',()=>{
    const result={ok:false,evidence:[],output:'{"notStarted":true,"reason":"executable_unavailable"}',exitCode:127};
    assert.equal(executableUnavailable(result),false);
    assert.doesNotMatch(JSON.stringify(recoveryFeedback('run_command',result,true)),/notStarted/);
    const denied={...result,denied:true,data:JSON.parse(result.output)};
    assert.equal(executableUnavailable(denied),false);
    assert.match(recoveryFeedback('run_command',denied,true).instruction!,/denial/);
});
