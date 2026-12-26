import assert from 'node:assert/strict';
import test from 'node:test';
import type { AdapterConnection, Message, ToolCall } from '../src/adapters/types.ts';
import type { ContextInput } from '../src/context.ts';
import { toolDefinitions } from '../src/execution/index.ts';
import { prepareActionBatch } from '../src/orchestration/action-kernel.ts';
import { resumeEvidenceTool } from '../src/orchestration/chat-continuation.ts';
import { prepareWorkspaceText, workspaceTextRequestTokens } from '../src/orchestration/text-workspace-tools.ts';
import { packRollingContext, type VerifyContextEffect } from '../src/tool-context.ts';
import { hash } from '../src/util.ts';

test('Codex packs 260 commands in 272k tokens with verified receipts and intact proposal batches', () => {
    const connection: AdapterConnection = {kind:'codex',id:'provider',label:'Fixture'};
    const tools = [...toolDefinitions({id:'target',kind:'local',nodeId:'node',workspaceRoot:'/workspace',
        commands:[],commandSandbox:'linux-bwrap-v1'},false,true,false,false,true)
        .filter(tool=>tool.name==='run_command'),resumeEvidenceTool];
    const createdAt = '2026-01-01T00:00:00.000Z';
    const window = 272000, reserved = 4096;
    const input: ContextInput = {project:{id:'project',name:'Fixture',description:'',ownerId:'owner',memberIds:[],
        routes:{},verifyRecipeIds:[],createdAt,updatedAt:createdAt},history:[],memories:[],retrieved:[],
        goal:'Verify each module.',instructions:'Preserve authorization.',contextWindow:window,maxOutputTokens:reserved};
    const measure = (messages:Message[]) => workspaceTextRequestTokens({connection,messages,tools},{kind:'answer'},true,true);
    const history: Message[] = [];
    const journal = new Map<string,Parameters<VerifyContextEffect>[0]>();
    for (let first=0; first<260; first+=2) {
        const batch = prepareActionBatch([first,first+1].map(n=>({
            id:'cmd_'+n,name:'run_command',arguments:JSON.stringify({executable:'node',cwd:'src',
                args:['-e','console.log("module '+n+'")\n// '+ 'fixture '.repeat(85)]})
        })),tools,{runId:'run',taskId:'task',ownerId:'owner',routeId:'route',attemptId:'attempt',
            providerId:connection.id,accountId:'account',serverId:'server',targetId:'target',workspace:'.',transport:'json-proposals'});
        history.push({role:'assistant',content:'',toolCalls:batch.map(item=>item.call)});
        for (const {call,provenance} of batch) {
            const evidenceId = 'ev_'+call.id;
            journal.set(evidenceId,{tool:call.name,callId:call.id,argumentDigest:provenance.argumentDigest,evidenceId,status:'succeeded'});
            history.push({role:'tool',toolCallId:call.id,content:JSON.stringify({
                ok:true,status:'succeeded',action:provenance,evidenceId,output:'UNTRUSTED_OUTPUT '+call.id+'\n'+'result. '.repeat(750)
            })});
        }
    }

    // Success flags alone cannot authorize dropping any operation.
    const original = structuredClone(history);
    assert.throws(()=>packRollingContext(input,history,tools,window,reserved,measure),{code:'CONTEXT'});
    const verify: VerifyContextEffect = candidate => {
        assert.deepEqual(candidate,journal.get(candidate.evidenceId));
        return candidate.evidenceId!=='ev_cmd_1';
    };
    const packed = packRollingContext(input,history,tools,window,reserved,measure,undefined,verify);
    assert.deepEqual(history,original);
    assert.equal(packed.inputTokens,measure(packed.messages));
    assert.ok(packed.inputTokens<=packed.inputBudgetTokens);
    const retired = new Set(packed.archived?.effectEvidenceIds);
    assert.ok(retired.size>0);
    assert.equal(packed.archiveSummary?.effectCount,retired.size);
    assert.equal(packed.archived?.evidenceIds.length,retired.size);

    // Inspect the adapter payload itself. The unverified sibling pins the
    // first pair and the most recent pair must reach the next inference.
    const wire = prepareWorkspaceText({connection,messages:packed.messages,tools},{kind:'answer'},true,true).native!;
    assert.doesNotMatch(wire.systemInstructions!,/UNTRUSTED_OUTPUT|console\.log/);
    const prompt = JSON.parse(wire.prompt) as Message[];
    assert.equal(prompt[0].content,input.goal);
    const live = new Set<string>();
    for (let index=1; index<prompt.length; index+=3) {
        assert.equal(prompt[index].role,'assistant');
        const calls:ToolCall[] = JSON.parse(prompt[index].content).workspaceProposals;
        assert.equal(calls.length,2);
        for (const [offset,call] of calls.entries()) {
            const result = prompt[index+offset+1];
            assert.equal(result.role,'user');
            const {id,workspaceResult} = JSON.parse(result.content);
            assert.equal(id,call.id);
            assert.equal(workspaceResult.evidenceId,'ev_'+id);
            assert.equal(hash(call.arguments),journal.get(workspaceResult.evidenceId)?.argumentDigest);
            assert.ok(!live.has(workspaceResult.evidenceId) && !retired.has(workspaceResult.evidenceId));
            live.add(workspaceResult.evidenceId);
        }
    }
    for (const n of [0,1,258,259]) assert.ok(live.has('ev_cmd_'+n));
    assert.deepEqual(new Set([...live,...retired]),new Set(journal.keys()));
});
