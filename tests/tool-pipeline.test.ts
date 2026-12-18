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
    assert.deepEqual(started,['write','other','area','agent','host']);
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
