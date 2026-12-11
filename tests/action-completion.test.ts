import test from 'node:test';
import assert from 'node:assert/strict';
import type { AgentTask, Evidence, Run } from '../src/contracts.ts';
import { unknownReceiptReferences, workspaceCompletion } from '../src/orchestration/action-completion.ts';

const task={id:'task',attempts:[{id:'attempt'}]} as AgentTask;
const run={id:'run',projectId:'project',ownerId:'owner',spec:{serverId:'server',targetId:'runner',workspace:'team'},
    operations:[{id:'operation',taskId:'task',kind:'write',state:'succeeded'}]} as Run;
const receipt:Evidence={id:'ev_'+'1'.repeat(32),projectId:run.projectId,runId:run.id,taskId:task.id,kind:'tool',title:'write_file',ok:true,
    output:'Written.',createdAt:new Date().toISOString(),details:{operationId:'operation',action:{runId:'run',taskId:'task',ownerId:'owner',attemptId:'attempt',
        serverId:'server',targetId:'runner',workspace:'team'}}};

test('workspace completion requires a successful mutation receipt with current run, attempt and destination',()=>{
    assert.deepEqual(workspaceCompletion(run,task,[receipt]).completed,[receipt.id]);
    for(const field of ['runId','taskId','ownerId','attemptId','serverId','targetId','workspace']) {
        const changed=structuredClone(receipt);
        (changed.details!.action as Record<string,unknown>)[field]='other';
        assert.deepEqual(workspaceCompletion(run,task,[changed]).completed,[],field);
    }
    for(const changes of [{title:'read_file'},{ok:false},{details:{...receipt.details,denied:true}},
        {details:{...receipt.details,operationId:'unknown'}},{runId:'older-run'}])
        assert.deepEqual(workspaceCompletion(run,task,[{...receipt,...changes}]).completed,[]);
});

test('completion repair is forbidden after a dispatched, denied, failed, uncertain or completed effect',()=>{
    assert.equal(workspaceCompletion({...run,operations:[]},task,[]).mayRepair,true);
    for(const state of ['dispatched','awaiting_approval','running','succeeded','failed','denied','uncertain'] as const)
        assert.equal(workspaceCompletion({...run,operations:[{...run.operations![0],state}]},task,[]).mayRepair,false,state);
    assert.equal(workspaceCompletion({...run,operations:[]},task,[{...receipt,ok:false}]).mayRepair,false);
});

test('read-only observations and a successful command without file effects never fulfill a workspace-change request',()=>{
    const proof={...receipt,title:'run_command'};
    assert.deepEqual(workspaceCompletion(run,task,[proof]).completed,[]);
    assert.deepEqual(workspaceCompletion(run,task,[{...proof,details:{...proof.details,fileChanges:[{path:'output.txt',kind:'created'}]}}]).completed,[receipt.id]);
});

test('receipt reference validation ignores inert code examples and accepts only known IDs in operational prose',()=>{
    const good=receipt.id,bad='ev_'+'2'.repeat(32),known=new Set([good]);
    assert.deepEqual(unknownReceiptReferences('Ricevuta reale '+good,known),[]);
    assert.deepEqual(unknownReceiptReferences('Proposta inviata: '+bad,known),[bad]);
    assert.deepEqual(unknownReceiptReferences('Ricevuta operativa `'+bad+'`',known),[bad]);
    assert.deepEqual(unknownReceiptReferences('Esempio:\n\n```json\n{"evidenceId":"'+bad+'"}\n```',known),[]);
    assert.deepEqual(unknownReceiptReferences('~~~text\n'+bad+'\n~~~\nRicevuta: '+good,known),[]);
});
