import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessageAction } from '../src/contracts.ts';
import { proposedCommand } from '../src/orchestration/workspace-tool-trace.ts';
import { terminalReceipt, workspaceInvocation } from '../src/shared/turn-trace.ts';
import { actionExplanation, describeAction } from '../web/chat/action-description.ts';
import { FixtureApi, setup } from './fixtures/control-room.ts';

const args = (script:string) => ({executable:'/bin/bash',args:['-lc','cd projects/example && '+script]});
const shell = (script:string) => {
    const {executable,args:argv}=args(script);
    return terminalReceipt([executable,...argv],'/workspace','PRIVATE_OUTPUT',false,0);
};

for (const native of [false,true]) test((native?'VS Code':'Web')+' command steps identify the operation in Bash proposals and recorded receipts', async t=>{
    const api=new FixtureApi();
    api.native=native;
    const message=api.state.conversations[0]!.messages[1]!;
    const script="sed -n '1340,1460p' src/engine/tradeService.ts";
    const command=args(script);
    const action:ChatMessageAction={title:'run_command',kind:'command',status:'awaiting_approval',
        invocation:workspaceInvocation('run_command',command),proposedCommand:proposedCommand(command,[])};
    Object.assign(message,{status:'streaming',text:'',actions:[action,
        {title:'run_command · bash',status:'succeeded',terminal:shell("grep -rn 'quoteLaunch' src/ | head -10")},
        {title:'run_command · bash',status:'succeeded',terminal:shell('node --require ./tests/bootstrap.cjs --test --test-concurrency=4 tests/*.test.js')}]});
    const {root,app,setLanguage,flush}=await setup(t,api);
    const descriptions=()=>Array.from(root.querySelectorAll('[data-message-id=m2] .progress-explanation'),row=>row.textContent!);
    assert.deepEqual(descriptions(),[
        'Attendo conferma per leggere le righe 1340–1460 di «tradeService.ts» con sed.',
        'Cerco «quoteLaunch» in «src» con grep.',
        'Avvio i test di «*.test.js» con node --test.',
    ]);
    action.status='running';
    await app.refresh();
    assert.match(descriptions()[0],/Mi preparo a leggere le righe/);
    action.status='succeeded';
    action.terminal=shell(script);
    delete action.proposedCommand;
    message.status='complete';
    message.text='Done';
    await app.refresh();
    assert.match(descriptions()[0],/^Leggo le righe 1340–1460/);
    setLanguage('en'); await flush();
    assert.match(descriptions()[0],/read lines 1340–1460 of “tradeService.ts” with sed/);
    assert.match(descriptions()[1],/search for “quoteLaunch” in “src” with grep/);
    assert.match(descriptions()[2],/run the tests in “\*\.test\.js” with node --test/);
    assert.doesNotMatch(descriptions().join(' '),/PRIVATE|projects\/example|bootstrap/);
});

test('shell step descriptions use only public selectors, not script bodies, credentials or command output',()=>{
    const describe=(command:string)=>{
        const action:ChatMessageAction={title:'run_command',status:'succeeded',terminal:{command,output:'PRIVATE',outputTruncated:false}};
        return actionExplanation(action,describeAction(action,false),false);
    };
    assert.match(describe(shell("rg -g '*.ts' -n 'one|two' tests").command),/«one\|two» in «tests» con rg/);
    assert.match(describe("sh -c 'cd src && pnpm run build'"),/build del progetto con pnpm run build/);
    assert.match(describe('powershell.exe -NoProfile -Command "[Console]::OutputEncoding = foo; Get-ChildItem -Filter *.glb"'),/Get-ChildItem \*\.glb/);
    assert.match(describe(shell('git status --short').command),/git status/);
    const samples=[
        shell('curl -H "Authorization: Basic PRIVATE" https://user:PRIVATE@example.org').command,
        shell('node -e "console.log(\'PRIVATE\')"').command,
        shell('grep -n "api_key=PRIVATE" src').command,
        shell('cat /tmp/file.txt && echo PRIVATE').command,
        'bash -c "printf PRIVATE" PRIVATE',
        'bash -lc "grep PRIVATE…',
        'bash ./check.sh --password PRIVATE',
        'powershell.exe -Command "Write-Host PRIVATE"',
    ].map(describe);
    assert.doesNotMatch(samples.join(' '),/PRIVATE|Authorization|example\.org|api_key|console\.log|password/);
    assert.match(samples[0],/curl/);
    assert.match(samples[6],/check\.sh/);
});
