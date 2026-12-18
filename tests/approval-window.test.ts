import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Approval, ChatMessage, ChatMessageAction, Run } from '../src/contracts.ts';
import { executeRemote } from '../src/execution/remote.ts';
import { CHAT_APPROVAL_MS, RUNNER_APPROVAL_MS } from '../src/execution/approval-window.ts';
import { operationSummary, withReconciliations } from '../web/chat/operation-summary.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

test('real runner negotiates a bounded approval window with compatibility for the old five-minute runner',async t=>{
    const {root,log,target}=await sshAssetHost(t);
    await mkdir(path.join(root,'project'));
    for (const legacy of [false,true]) {
        if (legacy) await writeFile(log+'.legacyApproval','');
        let channel:AbortSignal|undefined;
        const result=await executeRemote({target,workspace:'project',signal:AbortSignal.timeout(15_000),
            operation:{kind:'write',path:'review.txt',content:'no'},approve:async (_approval,wait)=>{
                assert.ok(wait);
                assert.equal(wait.maxWaitMs,legacy ? 270_000 : CHAT_APPROVAL_MS);
                assert.ok(wait.maxWaitMs < (legacy ? 300_000 : RUNNER_APPROVAL_MS));
                assert.equal(wait.signal.aborted,false);
                channel=wait.signal;
                return false;
            }});
        assert.equal(result.denied,true);
        assert.equal(channel?.aborted,true);
        await assert.rejects(readFile(path.join(root,'project/review.txt')),{code:'ENOENT'});
    }
});

test('a historical timed-out proposal stays distinct from a manual refusal in the same turn',()=>{
    const expiresAt='2026-03-01T10:00:00Z';
    const actions:ChatMessageAction[]=['one','two'].map(id=>({id,title:'write_file',status:'denied'}));
    const run={id:'run',status:'failed',operations:actions.map(({id})=>({id,kind:'write',state:'denied',approvalIds:['approval-'+id]}))} as Run;
    const approvals=[
        {id:'approval-one',runId:run.id,operationId:'one',status:'expired',expiresAt,decidedAt:expiresAt},
        {id:'approval-two',runId:run.id,operationId:'two',status:'denied',decidedBy:'owner',expiresAt,decidedAt:expiresAt}
    ] as Approval[];
    const rendered=withReconciliations(actions,run,approvals)!;
    assert.deepEqual(rendered.map(a=>a.status),['expired','denied']);
    assert.equal(actions[0]!.status,'denied');
    const message={runId:run.id,status:'error'} as ChatMessage;
    const both=operationSummary(message,run,[],false,rendered);
    assert.match(both.text,/Approvazione scaduta/);
    assert.match(both.text,/Proposta rifiutata/);
    const only=operationSummary(message,{...run,operations:run.operations!.slice(0,1)},[],true,rendered.slice(0,1));
    assert.match(only.text,/Approval expired/);
    assert.doesNotMatch(only.text,/denied/i);
});
