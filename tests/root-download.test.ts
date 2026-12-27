import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Application } from '../src/server.ts';
import { defaultConfig,loadConfig } from '../src/config.ts';
import type { Approval, Conversation, FullAccessGrant, Project, Run } from '../src/contracts.ts';
import { conversationDestination } from '../src/shared/conversation-destination.ts';
import { inspectStoppedDownload } from '../src/orchestration/operation-recovery.ts';
import { hash, now } from '../src/util.ts';
import { sshAssetHost } from './ssh-asset-fixture.ts';

const scenarios=['full','manual','replace','symlink','refuse','disabled'] as const;
for(const scenario of scenarios)test('SSH root chat download · '+scenario,{skip:process.platform!=='linux',timeout:45_000},async t=>{
    const {root,log,target}=await sshAssetHost(t,['huggingface.co'],true,true);
    const dir=path.dirname(root),folder=path.join(root,'models','variant');
    // Keep the installed runner unmodified. Only the coordinator opts in.
    target.workspaceSubdirectoriesOnly=false;
    target.runnerStateDirectory=path.join(dir,'private-journal');
    target.resourceMachineId='local:fixture';
    target.runnerGeneration=1;
    await writeFile(path.join(dir,'config.json'),JSON.stringify({targets:[{...target,kind:'local'}]}));
    if(scenario!=='disabled')target.workspaceRootDownloads=true;
    await writeFile(log+'.release','');
    await mkdir(path.dirname(folder));
    if(scenario==='symlink')await symlink(path.dirname(folder),folder);
    else if(scenario!=='full')await mkdir(folder);
    const args={path:'models/variant/model.gguf',url:'https://huggingface.co/fixture/weights',sha256:hash('weights')};
    const steps=scenario==='disabled'?[]:[
        ...(scenario==='full'?[{name:'create_directory',args:{path:'models/variant'}}]:[]),
        {name:'download_file',args}
    ];
    const directory=await mkdtemp(path.join(tmpdir(),'yed1z-root-download-'));
    const full=scenario==='full', json=scenario==='manual';
    let index=0, registry='';
    const app=new Application({directory,staticDir:directory,config:{
        ...defaultConfig(),port:0,telemetryIntervalMs:300000,targets:[],
        providers:[{id:'http-only-private',label:'Private Provider Label',kind:'openai-compatible',tag:json?'local':'cloud',
            baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],enabled:true,
            models:[{model:'chat-fixture',label:'Chat',contextWindow:32000,capabilities:json ? ['chat'] : ['chat','tools'],
                ...(json && {harnessToolTransport:'json-proposals' as const})}]}]},
        complete:async request=>{
            if(!index)registry=JSON.stringify(json?request.messages:request.tools);
            const step=steps[index++];
            const answer=full||json?'Trasferimento completato.':'Nessun file pubblicato.';
            return {text:json?JSON.stringify(step?{tool:step.name,arguments:step.args}:{answer}):step?'':answer,
                toolCalls:!json && step?[{id:'step'+index,name:step.name,arguments:JSON.stringify(step.args)}]:[],
                usage:{inputTokens:10,outputTokens:10},quota:{state:'unknown',source:'unknown',observedAt:now()},
                metrics:{totalMs:1,sources:{usage:'provider',ttft:'gateway',prefill:'unknown',decode:'unknown',context:'unknown'}}};
        }});
    t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
    const owner=app.store.createUser('Operator','admin');
    app.catalog.seed(owner.user);
    const routeId=app.catalog.models(owner.user)[0]!.id;
    const port=await app.listen();
    app.config.targets.push(target);
    async function post<T>(endpoint:string,body:unknown,status:number):Promise<T> {
        const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:'POST',
            headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
        const data=await response.json();
        assert.equal(response.status,status,JSON.stringify(data));
        return data as T;
    }
    const {conversation,project}=await post<{conversation:Conversation;project:Project}>(
        'workbench/servers/configured%3A'+target.id+'/conversations',{routeId,serverPath:root},201);
    const expectedWorkspace=conversationDestination(project,conversation);
    const base='conversations/'+conversation.id;
    const fullAccessGrantId=full?(await post<{grant:FullAccessGrant}>(base+'/full-access',
        {expectedWorkspace,confirm:true,durationMinutes:60},200)).grant.id:undefined;
    const run=await post<Run>(base+'/messages',{
        text:scenario==='disabled'?'Quali strumenti sono disponibili?':'Scarica il modello in '+args.path,
        mode:'chat',permissions:{write:full,commands:full,deploy:false},routeId,expectedWorkspace,fullAccessGrantId,webSearch:false,
        routing:{strategy:'pinned',fallbackRouteIds:[],automaticFallback:false}
    },202);
    const current=()=>app.store.require<Run>('run',run.id);
    const approvals=()=>app.store.all<Approval>('approval').filter(a=>a.runId===run.id);
    const pending=['manual','replace','refuse'].includes(scenario);
    for(let i=0;i<1000&&app.orchestrator.active.has(run.id)&&!approvals().length;i++)await wait(20);
    assert.equal(registry.includes('download_file'),scenario!=='disabled',current().error);
    if(pending){
        const approval=approvals()[0];
        assert.ok(approval,JSON.stringify(current().tasks[0].actions));
        assert.ok(approval.detail.includes(args.path) && approval.detail.includes(args.sha256));
        assert.equal(approval.digest,hash(approval.detail));
        if(scenario==='replace'){
            await rename(folder,folder+'-old');
            await mkdir(folder);
        }
        app.orchestrator.decide(owner.user,approval.id,scenario!=='refuse');
    }else assert.equal(approvals().length,0);
    await app.orchestrator.idle(run.id);
    const result=current(), op=result.operations?.find(o=>o.download);
    if(full||json){
        assert.equal(op?.state,'succeeded',JSON.stringify(result.tasks[0].actions));
        assert.equal(op?.resource?.path,path.join(root,args.path));
        assert.equal(op?.executionWorkspace,'models/variant');
        assert.equal(op?.download?.workspace,'.');
        assert.equal(op?.download?.request.path,args.path);
        assert.match(op!.download!.remoteParentIdentity!,/^[a-f0-9]{64}$/u);
        assert.equal(await readFile(path.join(root,args.path),'utf8'),'weights');
        assert.equal(approvals().length,full?0:1);
        if(full)assert.equal(op?.fullAccessApproved,true);
        else assert.equal(approvals()[0].consumedByOperationId,op!.id);
        assert.equal(result.status,'succeeded',result.error);
        assert.ok(op!.fileChanges?.some(c=>c.path===args.path),JSON.stringify(op!.fileChanges));
        // Simulate loss of the coordinator's last receipt, leaving the real runner journal untouched.
        op!.state='uncertain';
        app.store.put('run',result);
        await inspectStoppedDownload(app.orchestrator,result,op!,AbortSignal.timeout(8000));
        assert.equal(current().operations?.find(o=>o.id===op!.id)?.reconciliation?.outcome,'applied');
    }else {
        assert.notEqual(op?.state,'succeeded');
        if(scenario==='refuse')assert.equal(op?.state,'denied');
        if(scenario==='replace')assert.deepEqual(await readdir(folder+'-old'),[]);
        if(scenario!=='symlink')assert.deepEqual(await readdir(folder),[]);
        await assert.rejects(readFile(path.join(root,args.path)),{code:'ENOENT'});
    }
});

test('SSH root downloads require an explicit writable target and disjoint journal',async t=>{
    const dir=await mkdtemp(path.join(tmpdir(),'yed1z-root-config-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const file=path.join(dir,'config.json');
    const config={...defaultConfig(),targets:[{id:'test',nodeId:'strix01',kind:'ssh',sshHost:'fixture',commands:[],
        workspaceRoot:'/projects',runnerStateDirectory:'/state',resourceMachineId:'server-id',
        workspaceRootDownloads:true,workspaceDownloadHosts:['huggingface.co'],workspaceDurableDownloads:true}]};
    await writeFile(file,JSON.stringify(config));
    assert.equal(loadConfig(file).targets[0].workspaceRootDownloads,true);
    for(const override of [{kind:'local'},{workspaceSubdirectoriesOnly:true},{workspaceDurableDownloads:false},
        {runnerStateDirectory:'/projects/journal'},{runnerStateDirectory:'/state/../projects'},{resourceMachineId:undefined}]){
        await writeFile(file,JSON.stringify({...config,targets:[{...config.targets[0],...override}]}));
        assert.throws(()=>loadConfig(file));
    }
});
