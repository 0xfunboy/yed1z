import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { defaultConfig } from '../src/config.ts';
import type { AgentTask, Approval, Project, Run } from '../src/contracts.ts';
import { downloadApproval, downloadPolicy } from '../src/execution/download.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';
import { canRenewDownload, consumeDownloadApproval } from '../src/orchestration/download-approval.ts';
import { Application } from '../src/server.ts';
import { hash, now } from '../src/util.ts';

async function fixture(t:test.TestContext) {
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-approval-'));
    const app=new Application({directory,config:{...defaultConfig(),port:0,providers:[],targets:[]}});
    t.after(async()=>{ await app.close(); await rm(directory,{force:true,recursive:true}); });
    const {store,orchestrator:host}=app;
    const owner=store.createUser('Operator','operator').user;
    const target:ExecutionTarget={id:'gpu',kind:'ssh',sshHost:'fixture',nodeId:'strix01',workspaceRoot:directory,
        workspaceSubdirectoriesOnly:true,workspaceDownloadHosts:['huggingface.co'],commands:[]};
    app.config.targets.push(target);
    const project:Project={id:'project',ownerId:owner.id,memberIds:[],name:'Fixture',description:'',routes:{},targetId:target.id,
        verifyRecipeIds:[],createdAt:now(),updatedAt:now()};
    store.put('project',project);
    const task:AgentTask={id:'task',runId:'turn',role:'primary',instruction:'Download',label:'Download',routeId:'fixture',
        status:'running',dependencies:[],evidenceIds:[],attempt:1,actions:[]};
    const run:Run={id:task.runId,ownerId:owner.id,projectId:project.id,conversationId:'chat',goal:'Download',mode:'chat',
        status:'executing',phase:'Download',routeId:'fixture',tasks:[task],iteration:0,maxIterations:3,maxParallel:3,
        budget:{maxModelCalls:3,maxOutputTokens:1024,callsUsed:0,outputTokensUsed:0},permissions:{write:true,commands:false,deploy:false},
        createdAt:now(),updatedAt:now()};
    const ask=(path:string,maxWaitMs=60000)=>{
        const request={kind:'download' as const,path,url:'https://huggingface.co/fixture/'+path,sha256:hash(path),policyDigest:downloadPolicy(target)};
        const proposal=downloadApproval(target,'MODELS',request);
        const op=host.beginOperation(run,task,'write',proposal.title,hash(path),undefined,'op',undefined,
            {workspace:proposal.workspace,request,queued:true});
        task.actions!.push({id:op.id,title:proposal.title,kind:'tool',status:'dispatched'});
        const signal=new AbortController().signal;
        const decision=host.approveExecution(run,task,{...proposal,requiresExplicitApproval:true},signal,op,undefined,false,{maxWaitMs,signal});
        const id=op.approvalIds![0];
        return {id,op,proposal,decision};
    };
    return {store,host,run,owner,target,ask};
}

test('a timely decision survives a long queue but cannot be used for a different file, stale permission or second handoff',async t=>{
    const {store,host,run,owner,target,ask}=await fixture(t);
    const {id,op,proposal,decision}=ask('one.gguf');
    const a=host.decide(owner,id,true);
    assert.equal(await decision,true);
    assert.equal(op.state,'dispatched');
    assert.equal(run.tasks[0].actions?.[0].status,'pending');
    const consume=()=>consumeDownloadApproval(host,run,op,target,proposal);
    assert.equal(consumeDownloadApproval(host,run,op,target,{...proposal,detail:proposal.detail+' changed'}),false);
    assert.equal(consumeDownloadApproval(host,run,op,{...target,workspaceRoot:target.workspaceRoot+'/other'},proposal),false);
    store.put('approval',{...a,operationId:'other'});
    assert.equal(consume(),false);
    store.put('approval',{...a,decidedAt:a.expiresAt});
    assert.equal(consume(),false);
    const past=(hours:number)=>new Date(Date.now()-hours*3600000).toISOString();
    store.put('approval',{...a,createdAt:past(4),decidedAt:past(3.9),expiresAt:past(3)});
    store.put('user',{...owner,role:'viewer'});
    assert.equal(consume(),false);
    store.put('user',owner);
    assert.equal(consume(),true);
    assert.equal(store.require<Approval>('approval',id).consumedByOperationId,op.id);
    assert.ok(canRenewDownload(host,run,op,target));
    store.put('user',{...owner,role:'viewer'});
    assert.equal(canRenewDownload(host,run,op,target),false);
    assert.equal(consume(),false);
});

test('expired proposals never run and a restart fences only a transfer handed off to the runner',async t=>{
    const {store,host,run,owner,target,ask}=await fixture(t);
    const expired=ask('expired.gguf',0);
    assert.equal(await expired.decision,false);
    assert.equal(expired.op.approvalExpired,true);
    assert.throws(()=>host.decide(owner,expired.id,true),{code:'EXPIRED'});
    assert.equal(consumeDownloadApproval(host,run,expired.op,target,expired.proposal),false);
    const one=ask('one.gguf'),two=ask('two.gguf');
    for (const q of [one,two]) {
        host.decide(owner,q.id,true);
        assert.equal(await q.decision,true);
    }
    assert.ok(consumeDownloadApproval(host,run,one.op,target,one.proposal));
    assert.equal(host.approvalWaiters.size,0);
    store.recover();
    const recovered=store.require<Run>('run',run.id);
    assert.deepEqual(recovered.operations?.map(op=>op.state),['denied','uncertain','failed']);
    assert.equal(recovered.tasks[0].actions?.find(item=>item.id===two.op.id)?.status,'cancelled');
    assert.equal(consumeDownloadApproval(host,recovered,recovered.operations![2],target,two.proposal),false);
});
