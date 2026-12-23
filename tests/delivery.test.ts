import test from 'node:test';
import assert from 'node:assert/strict';
import type { Run,Evidence,MediaJob } from '../src/contracts.ts';
import { delivery, deliveryFacts, verifiedMedia, partialMessage, wantsDownloads } from '../src/orchestration/delivery.ts';
import { ChatObjective, defersIndependentWork } from '../src/orchestration/chat-objective.ts';
import { hash } from '../src/util.ts';

const run={id:'run',conversationId:'chat',goal:'Completa i download dei cinque shard.'} as Run;
test('A status question, a constraint or a separate authorization is not an independent handoff',()=>{
    const offer='Intanto posso preparare la parte indipendente. Vuoi che inizi?';
    const goal='Chiudi i punti aperti.';
    assert.ok(defersIndependentWork(goal,offer));
    assert.ok(defersIndependentWork('Finish the remaining tasks.','Meanwhile I can work on the tests.'));
    for (const request of ['Quali punti restano?', 'Aspetta prima di procedere.', 'Completa solo il riepilogo.', 'Finisci, ma prima chiedimi.'])
        assert.ok(!defersIndependentWork(request,offer),request);
    for (const answer of ['Serve la tua scelta. Vuoi che proceda?', 'Intanto non posso procedere.', 'Nel frattempo posso procedere solo se autorizzi.',
        'Intanto posso preparare il deploy in produzione.', 'Esempio `'+offer+'`'])
        assert.ok(!defersIndependentWork(goal,answer),answer);
});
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

test('transfer requests distinguish instructions, pasted commands and status questions',()=>{
    for(const goal of ['se abbiamo spazio inizia a scaricarlo, hai controllato?', 'va bene scarica il modello, scaricalo bene con resume',
        'Scaricali in models', 'Download `weights.bin`', 'Please download this file']) assert.ok(wantsDownloads(goal),goal);
    for(const goal of ['come va hai finito ?', 'download completato?', 'Download status', 'ho scaricato i pesi, testali',
        'Non scaricarli', 'Dammi solo il comando per scaricare il modello', 'Come posso scaricare il modello?',
        'Ho eseguito `download a.bin`, cosa devo fare?', 'Analizza il problema senza scaricare nulla'])
        assert.equal(wantsDownloads(goal),false,goal);
});
test('a model requires the complete shard set and a successful post-transfer test if requested',()=>{
    const check=(...rows:Evidence[])=>delivery({...run,goal:'Scarica il modello e quando arriva testalo.'},rows,[],{transfer:true})!;
    const cmd=(executable:string,...args:string[])=>({id:'ev_test',title:'run_command',ok:true,
        details:deliveryFacts('run_command',{executable,args},{ok:true,exitCode:0,output:'',evidence:[]})} as Evidence);
    const bench=cmd('python3','scripts/model_bench.py');
    const config={...read(1),details:deliveryFacts('inspect_file',{path:'scripts/test.py',sha256:hash('ok')},
        {ok:true,output:'',evidence:[],data:{sha256:hash('ok'),matches:true}})};
    assert.equal(check(config).verified,0);
    const parts=[1,2,3,4,5].map(i=>read(i));
    assert.equal(check(parts[0]).expected,6);
    assert.equal(check(bench,...parts).status,'partial');
    for(const decoy of [cmd('test','-e','scripts/benchmark.py'),cmd('echo','scripts/benchmark.py'),
        cmd('python3','bench.py','--help'),cmd('pytest','--collect-only'),cmd('bash','-lc','node --test tests/*.test.js | tail')])
        assert.equal(check(...parts,decoy).status,'partial');
    assert.equal(check(...parts,{...bench,ok:false}).items.at(-1)?.status,'failed');
    assert.equal(check(...parts,bench).status,'verified');
    assert.equal(check(...parts,cmd('python3','-u','scripts/model_bench.py')).status,'verified');
    assert.equal(check(...parts,bench,read(4,'wrong')).status,'partial');
});
