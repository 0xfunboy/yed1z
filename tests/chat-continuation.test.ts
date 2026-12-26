import test from 'node:test';
import assert from 'node:assert/strict';
import type { AgentTask, Evidence, Project, Run, RunOperation } from '../src/contracts.ts';
import { compileContext } from '../src/context.ts';
import { toolDefinitions } from '../src/execution/index.ts';
import type { ExecutionTarget } from '../src/execution/index.ts';
import type { Store } from '../src/store.ts';
import { hash } from '../src/util.ts';
import { priorRunnerInstalls } from '../src/workbench-provision.ts';
import { prepareActionBatch, type ActionScope } from '../src/orchestration/action-kernel.ts';
import { contextEffects } from '../src/orchestration/context-effects.ts';
import { chatContinuation, recordedRead, resumeEvidenceTool } from '../src/orchestration/chat-continuation.ts';

const scope:ActionScope={runId:'r',taskId:'t',ownerId:'owner',routeId:'route',providerId:'provider',accountId:'account',
    serverId:'server',targetId:'runner',workspace:'team',transport:'native-tools'};
const destination={targetId:scope.targetId,workspace:scope.workspace};

test('resume accepts only an attested bundle refresh on the exact same SSH destination',()=>{
    const install=(digit:string)=>({
        status:'installed',serverId:'s',refresh:true,machineIdentity:'machine',runnerDigest:digit.repeat(64),
        target:{kind:'ssh',id:'t',resourceMachineId:'ssh-1',sshHost:'host',workspaceRoot:'/team',remoteConfig:'/runner/config.json',
            remoteRunner:'/runner/installs/'+digit.repeat(64)+'/runner.mjs',nodeId:'node',commands:[]} satisfies ExecutionTarget
    });
    const before=install('a'), after=install('b');
    const prior=(old=before,current=after,target:ExecutionTarget=after.target)=>{
        const store={get:()=>after,all:()=>[old,current]} as unknown as Store;
        return priorRunnerInstalls(store,'s',target);
    };
    assert.deepEqual(prior(),[before.target]);
    for (const change of [{status:'preview'},{machineIdentity:'other'},{serverId:'other'},{runnerDigest:'d'.repeat(64)}]) {
        assert.deepEqual(prior({...before,...change}),[]);
        assert.deepEqual(prior(before,{...after,...change}),[]);
    }
    for (const change of [{sshHost:'other'},{workspaceRoot:'/other'},{remoteConfig:'/other.json'},{resourceMachineId:'ssh-2'}])
        assert.deepEqual(prior({...before,target:{...before.target,...change}}),[]);
    assert.deepEqual(prior(before,{...after,refresh:false}),[]);
    assert.deepEqual(prior(before,after,{...after.target,sshPort:2222}),[]);
});
test('a fleet rollout restores a chat checkpoint only for the attested prior target and exact runner transition',()=>{
    const from='1'.repeat(64),to='2'.repeat(64);
    const previous:ExecutionTarget={kind:'ssh',id:'t',resourceMachineId:'ssh-1',sshHost:'host',workspaceRoot:'/team',
        remoteConfig:'/runner/config.json',remoteRunner:'/runner/installs/'+from+'/runner.mjs',nodeId:'node',commands:[]};
    const current={...previous,remoteRunner:previous.remoteRunner!.replace(from,to)};
    const proof={serverId:'s',machineIdentity:'machine',from,to,previousTargetHash:hash(JSON.stringify(previous))};
    const prior=(change:Partial<typeof proof>,target:ExecutionTarget=current)=>{
        const store={get:()=>({target,runnerDigest:to,machineIdentity:'machine',runnerRefresh:{...proof,...change}}),all:()=>[]} as unknown as Store;
        return priorRunnerInstalls(store,'s',target);
    };
    assert.deepEqual(prior({}),[previous]);
    for (const change of [{serverId:'wrong'},{machineIdentity:'wrong'},{from:'3'.repeat(64)},{to:from},{previousTargetHash:''}])
        assert.deepEqual(prior(change),[]);
    for (const change of [{sshHost:'other'},{workspaceRoot:'/other'},{runnerGeneration:99},{remoteConfig:'/other.json'}])
        assert.deepEqual(prior({},{...current,...change}),[]);
});

const tools=toolDefinitions({id:'runner',kind:'local',nodeId:'node',workspaceRoot:'/workspace',commands:[]});
function fixture() {
    const run={id:'r',mode:'chat',projectId:'p',ownerId:'owner',spec:{serverId:'server'},operations:[]} as unknown as Run;
    const proofs:Evidence[]=Array.from({length:127},(_,i)=>({id:'ev_'+i,runId:'r',taskId:'t',projectId:'p',title:'read_file',
        ok:true,kind:'tool',createdAt:'2026-03-01T12:00:00Z',output:'observed['+i+'] password=HIDDEN',
        details:{action:{...scope,callId:'call-'+i},sourceRead:{path:'report-'+i+'.txt'}}}));
    const task={id:'t',runId:'r',role:'primary',actions:proofs.map(proof=>({title:proof.title,evidenceId:proof.id,
        invocation:'read_file(path="'+proof.id+'")',publicUpdate:'never replay model prose'})),
        evidenceIds:proofs.map(proof=>proof.id),reasoningSummary:{text:'never replay summary'},
        chatResume:{at:'2026-03-01T12:01:00Z',actionCount:proofs.length,evidenceCount:proofs.length,
            partialText:'Interrupted draft',reason:'TOOL_LIMIT'}} as AgentTask;
    return {task,run,proofs,restore:()=>chatContinuation(run,task,destination,id=>proofs.find(proof=>proof.id===id))!};
}

test('a late interruption admits an ordered checkpoint and only scoped previous receipts, including after repacking',()=>{
    const {restore,task}=fixture();
    const resume=restore();
    const input={resume:resume.context,project:{id:'p',name:'Sample',description:''} as Project,goal:'finish it',
        history:[],memories:[],retrieved:[],instructions:'system',contextWindow:32768};
    const messages=compileContext(input).messages;
    const text=messages.map(message=>message.content).join('\n');
    assert.match(text,/SAME TURN CHECKPOINT.*\n.*"step":127/);
    assert.ok(text.includes('observed[126]') && text.indexOf('observed[125]')<text.indexOf('observed[126]'));
    assert.match(text,/INCOMPLETE ASSISTANT DRAFT.*\n.*Interrupted draft/);
    assert.doesNotMatch(text,/HIDDEN|never replay|observed\[0\]/);
    assert.equal(messages.at(-1)?.content,'finish it');
    const reduced=compileContext(input,{omitOptionalSources:true}).messages.map(m=>m.content).join('\n');
    assert.match(reduced,/ev_126/);
    assert.doesNotMatch(reduced,/observed|Interrupted draft/);
    task.evidenceIds.push('ev_after_resume');
    const page=resume.query({});
    assert.ok('receipts' in page && page.total===127 && page.receipts.length===16 && page.nextCursor);
    const next=resume.query({cursor:page.nextCursor});
    assert.ok('receipts' in next && next.receipts[0].step===17);
    const detail=resume.query({evidenceId:'ev_0'});
    assert.ok('output' in detail && detail.output?.includes('observed[0]'));
    assert.throws(()=>resume.query({evidenceId:'ev_after_resume'}),{code:'TURN_EVIDENCE'});
    assert.throws(()=>resume.query({cursor:'-1'}),{code:'TURN_EVIDENCE'});
    for (const args of [{},{cursor:page.nextCursor},{evidenceId:'ev_0'}])
        assert.doesNotThrow(()=>prepareActionBatch([{id:'call-0',name:'read_turn_evidence',arguments:JSON.stringify(args)}],[resumeEvidenceTool],scope));
});

test('resumed receipts must match run, owner, task and destination, independently of display text',()=>{
    for(const override of [{runId:'foreign'},{ownerId:'foreign'},{projectId:'foreign'},{taskId:'foreign'},
        {details:{action:{workspace:'wrong'}}},{details:{action:{ownerId:'wrong'}}},{details:{action:{targetId:'wrong'}}}]) {
        const {proofs,restore}=fixture();
        Object.assign(proofs[1],override);
        assert.throws(restore,{code:'CHAT_RESUME'});
    }
    const {proofs}=fixture();
    assert.equal(recordedRead(proofs[0])?.args.path,'report-0.txt');
    assert.equal(recordedRead({...proofs[0],ok:false}),undefined);
    assert.deepEqual(recordedRead({...proofs[0],details:{}}),{tool:'search_files',args:{directory:'.'}});
});

test('effect identity survives repeated call IDs and transport changes without suppressing new work or reads',()=>{
    const make = (name:string,args:unknown,transport:ActionScope['transport'])=>prepareActionBatch([
        {id:'call-0',name,arguments:JSON.stringify(args)}],tools,{...scope,transport})[0];
    const write=make('write_file',{path:'one.txt',content:'abc'},'native-tools');
    const replay=make('write_file',{content:'abc',path:'one.txt'},'json-proposals');
    for (const state of ['succeeded','failed','denied','reconciled'] as const) {
        const {run,restore}=fixture();
        run.operations!.push({id:'op',taskId:'t',digest:write.digest,state,kind:'write'} as RunOperation);
        const resume=restore();
        assert.equal(resume.priorEffect(replay)?.state,state);
        const changed=make('write_file',{content:'xyz',path:'one.txt'},'native-tools');
        run.operations!.push({id:'new',taskId:'t',digest:changed.digest,state,kind:'write'} as RunOperation);
        assert.equal(resume.priorEffect(changed),undefined);
        assert.equal(resume.priorEffect(make('read_file',{path:'one.txt'},'native-tools')),undefined);
    }
});

test('chat resume does not bury the last real operation under pages of its own receipt index',()=>{
    const {proofs,restore}=fixture();
    for(const proof of proofs.slice(-20)) proof.details={chatEvidenceIndex:true};
    const resume=restore();
    assert.equal(resume.context.lastReceipt?.step,107);
    assert.equal(resume.context.evidenceCount,127);
    const last=resume.query({cursor:'96'});
    assert.ok('receipts' in last && last.total===107 && last.receipts.length===11 && !last.nextCursor);
    assert.equal(resume.receipts.length,127);
    for(const cursor of [' ', '0x10', '1e1', -1]) assert.throws(()=>resume.query({cursor}),{code:'TURN_EVIDENCE'});
});

test('only a retired, scoped and settled workspace receipt can be read back as an effect',()=>{
    const active={...scope,attemptId:'a'};
    const candidate={tool:'run_command',callId:'c',argumentDigest:hash('arguments'),evidenceId:'e',status:'failed' as const};
    const origin={...active,tool:candidate.tool,callId:candidate.callId,argumentDigest:candidate.argumentDigest};
    const proof:Evidence={id:'e',projectId:'p',runId:'r',taskId:'t',kind:'tool',title:'run_command',ok:false,
        output:'exit',createdAt:'now',details:{action:origin,attemptId:'a',operationId:'op'}};
    const op={id:'op',taskId:'t',attemptId:'a',kind:'command',digest:'digest',state:'failed',finishedAt:'now',evidenceId:'e'} as RunOperation;
    const run={id:'r',mode:'chat',ownerId:'owner',projectId:'p',operations:[op]} as Run;
    const terminal={command:'test',cwd:'.',exitCode:1};
    const task={id:'t',runId:'r',attempts:[{id:'a'}],evidenceIds:['e'],
        actions:[{id:'op',status:'failed',kind:'command',terminal,evidenceId:'e'}]} as AgentTask;
    const effects=contextEffects(run,task,active,()=>proof);
    assert.ok(effects.verify(candidate));
    assert.equal(effects.visible(proof),false);
    assert.equal(effects.verify({...candidate,argumentDigest:hash('different')}),false);
    assert.equal(effects.verify({...candidate,callId:'other'}),false);
    effects.retire(['e']);
    assert.ok(effects.visible(proof));
    for (const key of ['targetId','workspace','ownerId','serverId','runId','taskId','attemptId','tool']) {
        assert.equal(effects.visible({...proof,details:{...proof.details,action:{...origin,[key]:'other'}}}),false,key);
    }
    for (const state of ['running','denied','uncertain','awaiting_approval','reconciled','succeeded'] as const) {
        op.state=state;
        assert.equal(effects.visible(proof),false);
        assert.equal(effects.verify(candidate),false);
    }
    op.state='failed';
    for (const change of [{exitCode:undefined},{exitCode:0},{nativeStopConfirmed:true},{interruption:'timeout'}]) {
        Object.assign(task.actions![0],{terminal:{...terminal,...change}});
        assert.equal(effects.visible(proof),false);
    }
    Object.assign(task.actions![0],{terminal});
    assert.ok(effects.visible(proof));
    task.evidenceIds.length=0;
    assert.equal(effects.visible(proof),false);
});
