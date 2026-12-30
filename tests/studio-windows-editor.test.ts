import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { defaultConfig } from '../src/config.ts';
import type { Approval, Conversation, Project, Run } from '../src/contracts.ts';
import type { EditorJob, EditorMount } from '../src/editor-workspace-protocol.ts';
import { editorChatDirectory, executeEditorJob, selectedDirectory } from '../src/execution/editor-files.ts';
import { Application } from '../src/server.ts';
import { blueprint } from '../src/studio/recipes.ts';
import { hash } from '../src/util.ts';

type Completion = {
    model:string;
    messages:{role:string;content:string}[];
    tools?:{function:{name:string}}[];
};

async function localModel(t:test.TestContext, json:boolean, directory:string) {
    const calls:Completion[]=[];
    const server=createServer(async (req,res)=>{
        if(req.url!=='/v1/chat/completions' || req.method!=='POST') return res.writeHead(404).end();
        const raw:Buffer[]=[];
        for await(const chunk of req) raw.push(chunk);
        const request:Completion=JSON.parse(Buffer.concat(raw).toString());
        calls.push(request);
        const n=calls.length;
        const proposal=n===1 || n===4 ? {tool:'studio_manifest',arguments:{recipe:'godot'}}
            : n===2 ? {tool:'studio_file',arguments:{recipe:'godot',directory,file:'project.godot'}} : undefined;
        const answer=n===3?'File iniziale pronto.':'Manifesto consultato.';
        const content=json?JSON.stringify(proposal??{answer}):proposal?'':answer;
        const tool_calls=proposal&&!json?[{type:'function',id:'call-'+n,
            function:{name:proposal.tool,arguments:JSON.stringify(proposal.arguments)}}]:undefined;
        res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
            id:'local-'+n,object:'chat.completion',model:request.model,
            choices:[{index:0,message:{role:'assistant',content,tool_calls},finish_reason:tool_calls?'tool_calls':'stop'}],
            usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120}
        }));
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
    const address=server.address();
    assert.ok(address && typeof address!=='string');
    return {calls,baseUrl:'http://127.0.0.1:'+address.port+'/v1'};
}

async function exercise(t:test.TestContext,json:boolean) {
    const root=await mkdtemp(path.join(tmpdir(),'yed1z-studio-editor-'));
    const target='Giochi/Lume di Marea';
    const workspace='Tester/Source/Repos';
    const selected=path.join(root,'pc',workspace);
    await mkdir(path.join(selected,target),{recursive:true});
    const auth={key:'a'.repeat(64),session:'b'.repeat(32)};
    const pc:EditorMount={...await selectedDirectory(path.join(root,'pc')),platform:'win32',
        host:'DESKTOP-TEST',device:'c'.repeat(64),keyDigest:hash(auth.key)};
    const localFolder=await editorChatDirectory(pc,path.join(pc.path,workspace));
    const mount={...pc,path:'C:\\Users',deviceRoot:true};
    const folder={...localFolder,path:path.win32.join(mount.path,workspace)};
    // Exercise both an absolute path scoped to the chat and a relative Windows path.
    const directory=json?path.win32.normalize(target):path.win32.join(folder.path,target);
    const {calls,baseUrl}=await localModel(t,json,directory);
    const model=json?'qwen-fixture':'gemma-fixture';
    const app=new Application({directory:path.join(root,'state'),staticDir:root,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[
            {id:'local-gpu',label:'GPU',tag:'local',kind:'openai-compatible',enabled:true,
                baseUrl,nodeIds:[],inferenceHostNodeIds:['accelerator'],resourceGroupIds:[],
                models:[{model:'gemma-fixture',label:'Gemma',contextWindow:32000,capabilities:['chat','tools']}]},
            {id:'local-strix',label:'Dual Strix',tag:'local',kind:'openai-compatible',enabled:true,
                baseUrl,nodeIds:[],inferenceHostNodeIds:['strix01','strix02'],resourceGroupIds:[],
                models:[{model:'qwen-fixture',label:'Qwen',contextWindow:32000,capabilities:['chat'],
                    harnessToolTransport:'json-proposals'}]}
        ]
    }});
    t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
    const owner=app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const route=app.catalog.models(owner.user).find(r=>r.model===model);
    assert.ok(route);
    const port=await app.listen();
    const post=async<T>(endpoint:string,body:unknown):Promise<T>=>{
        const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:'POST',
            headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
        const data=await response.json();
        assert.ok(response.ok,endpoint+' '+JSON.stringify(data));
        return data as T;
    };
    const project=await post<Project>('projects',{name:'Computer',routes:{primary:route.id},editorMount:mount});
    const base='editor-workspaces/'+project.id+'/';
    const proof={key:auth.key,sessionId:auth.session,path:mount.path,directoryIdentity:mount.directoryIdentity};
    await post(base+'poll',{...auth,wait:false});
    const chat=await post<Conversation>('conversations/editor',{projectId:project.id,proof,folder});
    const send=(text:string)=>post<Run>('conversations/'+chat.id+'/messages',{
        text,mode:'chat',webSearch:false,routeId:route.id,editorScope:proof
    });
    const run=await send('Crea gioco Lume di Marea');
    const file=path.join(selected,target,'project.godot');
    const content=blueprint('godot').files['project.godot'];
    for(const approved of [false,true]){
        const {job}=await post<{job:EditorJob}>(base+'poll',auth);
        assert.ok(job,JSON.stringify(app.store.require<Run>('run',run.id).tasks[0].actions));
        assert.deepEqual(job.folder,folder);
        assert.equal(job.operation.kind,'write');
        assert.equal(job.operation.path,target+'/project.godot');
        assert.equal(job.operation.content,content);
        assert.equal(!!job.approvalDigest,approved);
        // Only translate the simulated drive to the test filesystem. The proposed
        // operation, approval digest and directory identities cross HTTP unchanged.
        const value=await executeEditorJob(pc,project.id,{...job,folder:localFolder},AbortSignal.timeout(3000),async()=>{
            assert.ok(approved);
            await post(base+'confirm',{...auth,jobId:job.id});
        });
        assert.ok('result' in value && value.result.ok===approved,JSON.stringify(value));
        await post(base+'complete',{...auth,jobId:job.id,value});
        if(!approved){
            const pending=()=>app.store.all<Approval>('approval').find(a=>a.runId===run.id && a.status==='pending');
            for(let attempt=0;attempt<100 && !pending();attempt++)await delay(10);
            const approval=pending();
            assert.ok(approval && approval.kind==='write');
            await assert.rejects(readFile(file),{code:'ENOENT'});
            await post('approvals/'+approval.id,{approved:true});
        }
    }
    await app.orchestrator.idle(run.id);
    const done=app.store.require<Run>('run',run.id);
    assert.equal(done.status,'succeeded',done.error);
    assert.deepEqual(done.operations?.map(o=>[o.kind,o.state]),[['write','succeeded']]);
    assert.equal(await readFile(file,'utf8'),content);
    const history=calls[2].messages.filter(message=>message.role==='assistant');
    const proposal=JSON.stringify(history.at(-1));
    assert.match(proposal,/studio_file/);
    assert.ok(proposal.includes(target));
    assert.ok(!proposal.includes('write_file') && !proposal.includes('config_version'));
    const next=await send('Continua');
    await app.orchestrator.idle(next.id);
    const resumed=app.store.require<Run>('run',next.id);
    assert.equal(resumed.status,'succeeded',resumed.error);
    assert.equal(resumed.operations?.length??0,0);
    assert.equal(calls.length,5);
    assert.ok(calls.every(request=>request.model===model));
    assert.ok(!JSON.stringify(calls).includes(auth.key));
    for(const request of [calls[0],calls[3]]){
        const system=request.messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');
        assert.ok(system.includes(JSON.stringify(folder.path)));
        assert.match(system,/"os":"Windows"/);
        assert.match(system,/Linux/);
        for(const name of ['gemma-fixture','qwen-fixture','01-COMPUTE','02-COMPUTE','Accelerator-GPU'])
            assert.ok(system.includes(name),name);
        const nodes=json?['01-COMPUTE','02-COMPUTE']:['Accelerator-GPU'];
        assert.ok(system.includes('"activeInference":'+JSON.stringify({nodes})));
        assert.ok(!system.includes(baseUrl));
        const tools=json?request.messages.at(-1)!.content:JSON.stringify(request.tools?.map(t=>t.function.name));
        assert.match(tools,/studio_manifest/);
        assert.match(tools,/studio_file/);
    }
    const revision=blueprint('godot').manifest.revision;
    for(const request of [calls[1],calls[4]]){
        const receipt=request.messages.findLast(m=>m.role===(json?'user':'tool'));
        assert.ok(receipt?.content.includes(revision));
    }
}

test('Windows editor and Linux local model keep Studio file approvals and follow-up through native tools',
    {timeout:20000},t=>exercise(t,false));
test('Windows editor and Linux local model keep Studio file approvals and follow-up through JSON proposals',
    {timeout:20000},t=>exercise(t,true));
