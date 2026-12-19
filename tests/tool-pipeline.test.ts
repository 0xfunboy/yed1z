import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { prepareActionBatch, type ActionScope, type PreparedAction } from '../src/orchestration/action-kernel.ts';
import { ToolPipeline } from '../src/orchestration/tool-pipeline.ts';
import type { Message } from '../src/adapters/types.ts';

const scope:ActionScope={runId:'run',taskId:'task',ownerId:'owner',routeId:'route',providerId:'provider',accountId:'account',transport:'native-tools'};
function action(id:string,name:string,args:Record<string,unknown>={}) {
    return prepareActionBatch([{id,name,arguments:JSON.stringify(args)}],
        [{name,description:name,parameters:{type:'object'}}],scope)[0];
}
function gate(){
    let release!:()=>void;
    const wait=new Promise<void>(resolve=>{release=resolve;});
    return {wait,release};
}
const completed=(a:PreparedAction)=>({role:'tool' as const,toolCallId:a.call.id,content:JSON.stringify({ok:true,id:a.call.id})});

test('independent tool work passes a blocked reader and respects parent paths and original reply order',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal);
    const messages:Message[]=[];
    const barrier=gate(),started:string[]=[];
    const actions=[action('write','write_file',{path:'a/one'}),action('read','read_file',{path:'A/one'}),
        action('scan','list_files',{directory:'a'}),action('other','write_file',{path:'b/two'}),
        action('area','find_files',{directory:'c'}),action('agent','consult_agents'),action('host','disk_usage')];
    const batch=pipeline.batch(actions,messages,{background:true},async (a,_signal,respond)=>{
        started.push(a.call.id);
        if (a.call.id==='write') await barrier.wait;
        respond(completed(a));
    });
    await tick();
    assert.deepEqual(started,['agent','write','other','area','host']);
    barrier.release();
    await batch;
    assert.deepEqual(messages,actions.map(completed));
    assert.deepEqual(started.slice(-2),['read','scan']);
    assert.equal(pipeline.size,0);
});

test('commands overlap fileless consultation and generation but fence arbitrary filesystem access',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal);
    const gateCommand=gate(),started:string[]=[];
    const batch=pipeline.batch([action('command','run_command'),action('read','read_file',{path:'source'}),
        action('advisor','consult_agents',{questions:[{question:'independent'}]}),action('asset','generate_asset'),
        action('shell','run_command',{executable:'other'})],[],{background:false},async (a,_signal,respond)=>{
        started.push(a.call.id);
        if(a.call.id==='command') await gateCommand.wait;
        respond(completed(a));
    });
    await tick();
    assert.deepEqual(started,['command','advisor','asset']);
    gateCommand.release();
    await batch;
    assert.deepEqual(started.slice(-2),['read','shell']);
});

test('a late dependency joins a pending transfer without repeating it and new receipts keep their tool IDs',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal);
    const messages:Message[]=[];
    const barrier=gate(),started:string[]=[];
    const one=action('original','download_file',{path:'file.bin'});
    await pipeline.batch([one],messages,{background:true},async(a,_signal,respond)=>{
        started.push(a.call.id);
        await barrier.wait;
        respond(completed(a));
    });
    assert.equal(JSON.parse(messages[0].content).status,'pending');
    const batch=pipeline.batch([action('repeat','download_file',{path:'file.bin'}),action('verify','read_file',{path:'file.bin'}),
        action('other','read_file',{path:'other.txt'})],messages,{background:true},async(a,_signal,respond)=>{
        started.push(a.call.id);
        respond(completed(a));
    });
    await tick();
    assert.deepEqual(started,['original','other']);
    barrier.release();
    await batch;
    await pipeline.collect(messages,'all');
    assert.deepEqual(started,['original','other','verify']);
    assert.deepEqual(messages.map(m=>m.toolCallId),['original','repeat','verify','other']);
    assert.equal(messages[0].content,messages[1].content);
    assert.ok(messages.every(m=>JSON.parse(m.content).ok));
});

test('bounded admission stops queued work on revocation and drains active handlers',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal);
    const gateAction=gate(),started:string[]=[],finished:string[]=[];
    const batch=pipeline.batch(Array.from({length:18},(_,i)=>action(String(i),'read_file',{path:'dir/'+i})),
        [],{background:true},async (a,signal)=>{
            started.push(a.call.id);
            if(a.call.id==='0') {
                await gateAction.wait;
                throw new Error('revoked');
            }
            await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
            finished.push(a.call.id);
            signal.throwIfAborted();
        });
    assert.equal(started.length,6);
    gateAction.release();
    await assert.rejects(batch,/revoked/);
    await pipeline.close();
    assert.equal(started.length,6);
    assert.equal(finished.length,5);
});

test('overlapping effects execute once and reads after a transfer leave the parent free',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal),barrier=gate(),messages:Message[]=[];
    const started:string[]=[];
    const batch=pipeline.batch([action('first','download_file',{path:'data'}),
        action('echo','download_file',{path:'data'}),action('verify','read_file',{path:'data'}),
        action('other','read_file',{path:'notes'})],messages,{background:true},async (a,_signal,reply)=>{
        started.push(a.call.id);
        if (a.call.id==='first') await barrier.wait;
        reply(completed(a));
    });
    const timer=setTimeout(()=>barrier.release(),5000);
    try {
        await batch;
        assert.deepEqual(started,['first','other']);
        assert.deepEqual(messages.map(m=>JSON.parse(m.content).status??'done'),['pending','pending','pending','done']);
    } finally {clearTimeout(timer);barrier.release();await pipeline.collect(messages,'all');}
    assert.deepEqual(started,['first','other','verify']);
    assert.equal(messages[0].content,messages[1].content);
});

test('parkable missions parallelize independent reads but keep approval checkpoints exclusive',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal),barrier=gate(),started:string[]=[];
    const batch=pipeline.batch([action('a','read_file',{path:'a'}),action('b','read_file',{path:'b'}),
        action('checkpoint','write_file',{path:'c'}),action('after','read_file',{path:'d'})],
        [],{background:false,parkable:true},async(a,_signal,reply)=>{
            started.push(a.call.id);
            if(a.call.id==='a') await barrier.wait;
            reply(completed(a));
        });
    await tick();
    assert.deepEqual(started,['a','b']);
    barrier.release();
    await batch;
    assert.deepEqual(started,['a','b','checkpoint','after']);
});

test('model hashes share two slots, fence transfers at the same path and release unrelated workspace work',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal),messages:Message[]=[];
    const barrier=gate(),started:string[]=[];
    const shared={path:'weights/part.bin',destination:'models'};
    const actions=[action('transfer','download_file',shared),action('hash','inspect_file',shared),
        action('models','list_files',{destination:'models',directory:'weights'}),
        ...['a','b','c'].map(path=>action(path,'inspect_file',{path})),
        action('work','list_files',{directory:'weights'})];
    const batch=pipeline.batch(actions,messages,{background:true},async (a,_signal,respond)=>{
        started.push(a.call.id);
        await barrier.wait;
        respond(completed(a));
    });
    await tick();
    assert.deepEqual(started,['transfer','a','b','work']);
    barrier.release();
    await batch;
    await pipeline.collect(messages,'all');
    assert.deepEqual(messages,actions.map(completed));
});

test('repeated pending inspections share a single binary read up to the next write, with separate reply IDs',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal);
    const messages:Message[]=[], started:string[]=[];
    const gateFirst=gate(),gateLast=gate();
    const file={path:'weights/part.gguf',destination:'models'};
    const inspect=(id:string)=>action(id,'inspect_file',{...file,sha256:'b'.repeat(64)});
    const batch=pipeline.batch([inspect('first'),inspect('echo'),action('mutate','download_file',file),inspect('after')],
        messages,{background:true},async (a,_signal,respond)=>{
            started.push(a.call.id);
            if (a.call.id==='first') await gateFirst.wait;
            if (a.call.id==='after') await gateLast.wait;
            respond(completed(a));
        });
    await tick();
    const receipt=pipeline.collect(messages,'next');
    assert.deepEqual(started,['first']);
    gateFirst.release();
    await receipt;
    await tick();
    assert.deepEqual(started,['first','mutate','after']);
    gateLast.release();
    await batch;
    assert.deepEqual(messages.map(m=>[m.toolCallId,JSON.parse(m.content).id]),
        [['first','first'],['echo','first'],['mutate','mutate'],['after','after']]);
    // A later inspection must read the host again.
    await pipeline.batch([inspect('fresh')],messages,{background:true},async(a,_,send)=>{started.push(a.call.id);send(completed(a));});
    assert.equal(started.at(-1),'fresh');
    await pipeline.collect(messages,'next');
});

test('queued download approvals keep dependencies and release worker slots, including on cancellation',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal);
    const started:string[]=[],asked:string[]=[],settled:string[]=[];
    const actions=[...Array.from({length:8},(_,i)=>action(String(i),'download_file',{path:'parts/'+i})),
        action('echo','download_file',{path:'parts/3'}),action('conflict','download_file',{path:'parts/3',url:'other'}),
        action('read','read_file',{path:'parts/3'}),action('unrelated','read_file',{path:'README.md'})];
    const batch=pipeline.batch(actions,[],{background:false,prepareDownload:()=>true},async (a,signal,reply,admit)=>{
        if (admit) {
            asked.push(a.call.id);
            if (await admit(Promise.resolve(true))) {
                started.push(a.call.id);
                await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
            }
        } else started.push(a.call.id);
        settled.push(a.call.id);
        reply(completed(a));
    });
    await tick();
    assert.deepEqual(asked,['0','1','2','3','4','5','6','7']);
    assert.deepEqual(started.sort(),['0','1','unrelated']);
    await pipeline.close();
    await assert.rejects(batch,{name:'AbortError'});
    assert.deepEqual(settled.sort(),[...asked,'unrelated']);
});

test('download decisions are scoped to one destination and partial counts reflect receipts after compaction',async()=>{
    const { refusedTransfer,transferOutcomes }=await import('../src/orchestration/download-outcomes.ts');
    const original=action('dl','download_file',{path:'part.bin',sha256:'a'.repeat(64)});
    const denied={id:'op1',taskId:'task',kind:'write' as const,digest:original.digest,state:'denied' as const,
        label:'download_file',startedAt:'2026-01-01',approvalExpired:true as const,
        download:{workspace:'engine',request:{kind:'download' as const,url:'https://example.org/part.bin',path:'part.bin',policyDigest:'policy'}}};
    const echo=action('echo','download_file',{path:'part.bin',destination:'workspace',sha256:'A'.repeat(64)});
    assert.equal(refusedTransfer([denied],'task',echo,'engine'),denied);
    assert.equal(refusedTransfer([denied],'task',echo,'MODELS'),undefined);
    assert.equal(refusedTransfer([denied],'another',echo,'engine'),undefined);
    const success={...denied,id:'op2',state:'succeeded' as const,approvalExpired:undefined,evidenceId:'receipt'};
    const counts=transferOutcomes([denied,success,{...success,id:'op3',evidenceId:undefined},{...denied,taskId:'another'}],'task');
    assert.match(counts,/"expired":1,"succeeded":1,"unverified":1/u);
    assert.doesNotMatch(counts,/part.bin|example.org/u);
});

test('uncertain transfer drains independent siblings and fences dependent tools transitively',async()=>{
    const pipe=new ToolPipeline(new AbortController().signal),started:string[]=[],finished:string[]=[];
    const job=pipe.batch([action('bad','download_file',{path:'models/x'}),action('good','download_file',{path:'models/y'}),
        action('consumer','inspect_file',{path:'models/x'}),action('observer','read_file',{path:'src/index.ts'}),
        action('write','write_file',{path:'models/x'}),action('scan','list_files',{directory:'models'})],[],{background:false},
        async(a,signal,respond)=>{
            started.push(a.call.id);
            if(a.call.id==='bad')throw Object.assign(new Error('uncertain'),{code:'REMOTE_UNCERTAIN'});
            await tick();
            signal.throwIfAborted();finished.push(a.call.id);
            respond(completed(a));
        });
    await assert.rejects(job,/uncertain/);
    assert.deepEqual(started.sort(),['bad','good','observer']);
    assert.deepEqual(finished.sort(),['good','observer']);
    await pipe.close();
});

test('a slow advisory group lets the planner continue and joins the same request while pending',async()=>{
    const pipeline=new ToolPipeline(new AbortController().signal),messages:Message[]=[],lock=gate();
    const seen:string[]=[];
    const request=(id:string)=>action(id,'consult_agents',{questions:[{question:'Review the build'}]});
    const invoke=async (actions:PreparedAction[])=>pipeline.batch(actions,messages,{background:true},async(a,_signal,respond)=>{
        seen.push(a.call.id);
        if (a.call.name==='consult_agents') await lock.wait;
        respond(completed(a));
    });
    const timer=setTimeout(()=>lock.release(),5000);
    try {
        await invoke([request('review')]);
        assert.equal(pipeline.size,1);
        await invoke([request('again'),action('read','read_file',{path:'src/a'})]);
        assert.deepEqual(seen,['review','read']);
    } finally {clearTimeout(timer);lock.release();await pipeline.collect(messages,'all');}
    assert.deepEqual(messages.map(m=>JSON.parse(m.content).id),['review','review','read']);
});

test('only independent readers may join a batch with isolated writers',async()=>{
    const {readyWorkerBatch}=await import('../src/orchestration/task-dispatch.ts');
    const tasks=['coder','researcher','coder','tester'].map((role,i)=>({role,id:String(i)})) as import('../src/contracts.ts').AgentTask[];
    const select=(max:number,limit:number,isolated:boolean)=>readyWorkerBatch(tasks,max,limit,isolated).map(t=>t.id);
    assert.deepEqual(select(3,2,true),['0','2','1']);
    assert.deepEqual(select(1,2,true),['0']);
    assert.deepEqual(select(3,1,true),['0']);
    assert.deepEqual(select(3,2,false),['0']);
});
