import test from 'node:test';
import assert from 'node:assert/strict';
import type { Run,Evidence,MediaJob } from '../src/contracts.ts';
import { delivery, deliveryFacts, verifiedMedia, partialMessage } from '../src/orchestration/delivery.ts';
import { ChatObjective } from '../src/orchestration/chat-objective.ts';
import { hash } from '../src/util.ts';

const run={id:'run',conversationId:'chat',goal:'Completa i download dei cinque shard.'} as Run;
const read=(i:number,revision='original',denied=false):Evidence=>{
    const file='m-0000'+i+'-of-00005.gguf';
    const result={ok:!denied && revision==='original',denied,output:'',evidence:[],data:{sha256:hash(revision),matches:revision==='original'}};
    return {title:'inspect_file',id:'ev_'+i+revision,ok:result.ok,
        details:{...deliveryFacts('inspect_file',{destination:'models',path:file,sha256:hash('original')},result),denied}} as Evidence;
};
test('transfer checklist validates every shard against its own latest version, keeping failures independent',()=>{
    const check=(...rows:Evidence[])=>delivery(run,rows,[],{transfer:true})!;
    const parts=[1,2,3,4,5].map(i=>read(i));
    assert.deepEqual([check().verified,check().expected],[0,5]);
    assert.equal(check(parts[0],parts[0]).verified,1);
    const partial=check(...parts.slice(0,3),read(4,'original',true),read(5,'broken'));
    assert.equal(partial.status,'partial');
    assert.equal(partial.verified,3);
    assert.match(partialMessage(partial),/3\/5.*\n.*rifiutato/u);
    assert.equal(check(...parts.slice(0,4),read(5,'wrong')).verified,4);
    assert.equal(check(...parts).status,'verified');
    const changed=check(...parts,read(4,'changed'));
    assert.equal(changed.verified,4);
    assert.equal(changed.status,'partial');
    assert.equal(changed.items[3]?.status,'changed');
    assert.equal(check(...parts,read(4,'changed'),read(4)).status,'verified');
    const single=delivery({...run,goal:'Scarica m-00001-of-00005.gguf.'},[parts[0]],[],{transfer:true})!;
    assert.equal(single.expected,1);
    assert.equal(single.status,'verified');
});
test('same file in another folder or without expected digest is not proof of the requested download',()=>{
    const report=delivery({...run,goal:'Scarica family/model.gguf'},[read(1)],[],{transfer:true})!;
    assert.equal(report.verified,0);
    const unknown=deliveryFacts('download_file',{path:'a.gguf'},{ok:true,output:'',evidence:[],data:{verified:true,sha256:hash('data')}});
    assert.equal(unknown.transferCheck?.valid,false);
});
test('failed polls return the prior reference until a mutation changes the observation',()=>{
    const tracker=new ChatObjective(true);
    tracker.recordRead('inspect_file','a',{ok:false,output:'missing',evidence:[]},'receipt',false);
    assert.equal(tracker.failedRead('a')?.evidenceId,'receipt');
    assert.equal(tracker.failedRead('b'),undefined);
    tracker.recordRead('download_file','b',{ok:true,output:'done',evidence:[]},'download',true);
    assert.equal(tracker.failedRead('a'),undefined);
});
test('media success requires an authorized job from this chat with a real matching output',()=>{
    const request={...run,goal:'Genera un video di 5 secondi in MP4',spec:{mediaRequest:'video.generate'}} as Run;
    const job={runId:'run',conversationId:'chat',type:'video.generate',status:'succeeded',job_id:'j',metrics:{clip_duration_s:5},model:{id:'m'},
        outputs:[{name:'clip.mp4',mime:'video/mp4',bytes:22,sha256:hash('data')}]} as MediaJob;
    assert.equal(verifiedMedia(request,job),true);
    assert.equal(verifiedMedia(request,{...job,conversationId:'foreign'}),false);
    assert.equal(verifiedMedia(request,{...job,outputs:[]}),false);
    assert.equal(verifiedMedia(request,{...job,metrics:{...job.metrics,clip_duration_s:1}}),false);
    assert.equal(delivery(request,[],[],{})?.verified,0);
});

test('retry limits cover non-file observations, require new evidence and never turn a denial into permission',()=>{
    const objective=new ChatObjective(false);
    const failed={ok:false,output:'unavailable',evidence:[]};
    objective.recordRead('service_status','service',failed,'first',false);
    objective.recordRead('list_files','denied',{...failed,denied:true},'permission',false);
    objective.recordRead('run_command','command',failed,'second',true);
    assert.equal(objective.failedRead('service')?.evidenceId,'first');
    objective.recordRead('run_command','command',{...failed,ok:true},'third',true);
    assert.equal(objective.failedRead('service'),undefined);
    assert.equal(objective.retryOf('service'),'first');
    objective.recordRead('service_status','service',failed,'fourth',false);
    objective.recordRead('run_command','command',{...failed,ok:true},'fifth',true);
    assert.equal(objective.failedRead('service')?.attempts,2);
    assert.equal(objective.failedRead('denied')?.evidenceId,'permission');
});
