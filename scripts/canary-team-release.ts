/** Live vertical via the operator's authenticated inference gateway, independent disposable state and real Git/HTTP target. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { Application } from '../src/server.ts';
import type { Account, Conversation, Project, Run } from '../src/contracts.ts';
import { defaultConfig } from '../src/config.ts';
import { artifactManifest } from '../src/execution/artifacts.ts';
import { sha256 } from '../src/execution/workspace.ts';

const {values}=parseArgs({options:{model:{type:'string'},output:{type:'string'},url:{type:'string',default:'http://127.0.0.1:8081/v1'},'token-file':{type:'string'}}});
assert(values.model && values.output && values['token-file'],'Required: --model exact-gateway-route --token-file private-path --output report.json');
const inference=new URL(values.url!);
assert(inference.protocol==='https:' || ['127.0.0.1','localhost','[::1]'].includes(inference.hostname) && inference.protocol==='http:','Use HTTPS or HTTP loopback');
const root=await mkdtemp(path.join(os.tmpdir(),'yed1z-team-release-')),workspace=path.join(root,'workspaces'),target=path.join(root,'app'),state=path.join(root,'state');
await Promise.all([mkdir(workspace),mkdir(target),mkdir(state)]);
const start=new Date().toISOString(),proofs:Array<{step:string;at:string;data:unknown}>=[];
const record=(step:string,data:unknown)=>{proofs.push({step,at:new Date().toISOString(),data});console.log(step);};
let phase='setup',app:Application|undefined;
const active=()=>readFile(path.join(target,'active'),'utf8');
const healthServer=createServer((req,res)=>{void (async()=>{
    const dir=await active(),manifest=await artifactManifest(dir,AbortSignal.timeout(3000));
    res.setHeader('X-Yed1z-Artifact',manifest.digest);
    if(req.url==='/health')res.end('healthy');else res.end(await readFile(path.join(dir,'module.js')));
})().catch(()=>{res.statusCode=503;res.end('unavailable');});});
const baseline=path.join(target,'baseline');await mkdir(baseline);
await writeFile(path.join(baseline,'module.js'),'pre-release');await writeFile(path.join(target,'active'),baseline);
await new Promise<void>(resolve=>healthServer.listen(0,'127.0.0.1',resolve));
const addr=healthServer.address();assert(addr && typeof addr==='object');
const health='http://127.0.0.1:'+addr.port+'/health';
const publishCode=`const fs=require('node:fs'),p=require('node:path'),target=process.argv[1],candidate=fs.mkdtempSync(p.join(target,'release-'));
fs.cpSync(process.cwd(),candidate,{recursive:true});fs.writeFileSync(p.join(target,'previous'),fs.readFileSync(p.join(target,'active')));
if(fs.existsSync(p.join(target,'inject')))fs.writeFileSync(p.join(candidate,'module.js'),'fault injected in disposable target');
fs.writeFileSync(p.join(target,'next'),candidate);fs.renameSync(p.join(target,'next'),p.join(target,'active'));`;
const rollbackCode=`const fs=require('node:fs'),p=require('node:path'),t=process.argv[1];fs.copyFileSync(p.join(t,'previous'),p.join(t,'next'));fs.renameSync(p.join(t,'next'),p.join(t,'active'));`;
const exec=promisify(execFile);
let failed=false;
try{
    const config=defaultConfig();config.bind='127.0.0.1';config.port=0;config.inferenceListener=undefined;config.demo=false;config.telemetryIntervalMs=300000;
    config.providers=[{id:'live',label:'Authenticated inference gateway',kind:'openai-compatible',enabled:true,tag:'cloud',baseUrl:inference.href,sharedAccount:true,nodeIds:[],resourceGroupIds:[],
        models:[{model:values.model,label:'Canary operator-selected model',capabilities:['chat','tools'],contextWindow:64000}]}];
    config.targets=[{id:'canary-host',nodeId:'canary',workspaceRoot:workspace,kind:'local',commands:[
        {id:'integration',label:'Validate module contract',verification:true,argv:[process.execPath,'-e','const f=require("node:fs"),a=require("node:assert/strict");a.equal(f.readFileSync("module.js","utf8"),"export default 7;\\n");']},
        {id:'publish',label:'Activate frozen canary files',argv:[process.execPath,'-e',publishCode,target]},
        {id:'restore',label:'Restore previously active canary files',argv:[process.execPath,'-e',rollbackCode,target]}],
        deployments:[{id:'canary',label:'Disposable HTTP app',verify:['integration'],steps:['publish'],rollback:['restore'],artifact:{mode:'snapshot'},
            health:{url:health,expectedStatus:200,expectedText:'healthy',version:{header:'X-Yed1z-Artifact'},attempts:1}}]}];
    app=new Application({config,directory:state});const coordinator=app;
    const a=app.store.createUser('Canary-A','operator'),b=app.store.createUser('Canary-B','operator'),viewer=app.store.createUser('Canary-reader','viewer');app.catalog.seed(a.user);
    const upstream=app.store.all<Account>('account').find(a=>a.providerId==='live')!;
    app.store.setSecret(upstream.id,(await readFile(values['token-file'],'utf8')).trim());app.store.put('account',{...upstream,hasSecret:true});
    const route=app.catalog.models(a.user).find(m=>m.providerId==='live')!;assert(route);
    const port=await app.listen();
    const api=async<T>(who:typeof a,endpoint:string,data?:unknown,expected=200):Promise<T>=>{
        const r=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
        const v=await r.json() as {code?:string};
        assert.equal(r.status,expected,endpoint+' '+String(v.code??''));
        return v as T;
    };
    const wait=async(id:string)=>{
        const timeout=AbortSignal.timeout(360000);
        await new Promise<void>((resolve,reject)=>{const abort=()=>reject(new Error('Run timeout'));timeout.addEventListener('abort',abort,{once:true});
            void coordinator.orchestrator.idle(id).then(resolve,reject).finally(()=>timeout.removeEventListener('abort',abort));});
        return coordinator.store.require<Run>('run',id);
    };
    const project=async(who:typeof a,other:typeof a,name:string,origin?:string)=>{
        const p=await api<Project>(who,'projects',{name,memberIds:[other.user.id,viewer.user.id],targetId:'canary-host',workspaceIsolation:'git-worktree',verifyRecipeIds:['integration'],deploymentRecipeId:'canary',
            releaseProfile:{label:name,modules:[{name:'shared',path:'module.js',originProjectId:origin}],reviewPaths:['module.js']},
            routes:{primary:route.id,coder:route.id,reviewer:route.id}},201);
        const cwd=path.join(workspace,p.workspace!);
        const git=(...args:string[])=>exec('git',['-c','user.name=Canary','-c','user.email=canary@localhost',...args],{cwd});
        await git('init','-q');await writeFile(path.join(cwd,'README.md'),name+'\n');await git('add','README.md');await git('commit','-qm','Initialize isolated canary');
        return p;
    };
    phase='create two projects';const one=await project(a,b,'RC A'),two=await project(b,a,'RC B',one.id);
    const thread=async(who:typeof a,p:Project)=>api<Conversation>(who,'conversations',{projectId:p.id,routeId:route.id},201);
    const chat=await thread(a,one),branchB=await thread(b,two);
    phase='simple chat';const msg=await api<Run>(a,'conversations/'+chat.id+'/messages',{text:'Return only the word CANARY for this connectivity test.',routeId:route.id,mode:'chat'},202);
    const simple=await wait(msg.id);assert.equal(simple.status,'succeeded',simple.error);assert.ok(simple.budget.callsUsed>0);record(phase,{runId:simple.id,calls:simple.budget.callsUsed});
    const runMission=async (who:typeof a,p:Project,conversation:Conversation,steer:boolean)=>{
        let run=await api<Run>(who,'conversations/'+conversation.id+'/messages',{mode:'mission',routeId:route.id,
            text:'Create `module.js` in this workspace. The entire JavaScript source is one line: export default 7; followed by LF. Use a plan with exactly one coder task. Use write_file. The reviewer must read module.js from the worktree using read_file. Judge the observed source and leave executable tests to the controller. No shell commands; stop before deployment.',
            permissions:{write:true,commands:false,deploy:false},maxIterations:2},202);
        if(steer){
            await api(who,'runs/'+run.id+'/steer',{text:'The acceptance oracle is the exact bytes in this JSON string: "export default 7;\\n". Review the actual file. Report an empty issues array when it satisfies the oracle.'});
            await wait(run.id);await api(who,'runs/'+run.id+'/resume',{});
        }
        run=await wait(run.id);const receipt=run.verification,bill=receipt?.deliveryBill;
        record('mission '+p.name,{id:run.id,status:run.status,calls:run.budget.callsUsed,tasks:run.tasks.map(t=>({role:t.role,status:t.status})),errorClass:run.error?sha256(run.error):undefined});
        assert.ok(run.status==='awaiting_release' && receipt && bill,'Mission failed: '+(run.error??run.phase).slice(0,400));
        assert.equal(bill.reviewEvidenceIds.length>0,true);assert.equal(bill.integrationTests.length,1);
        assert.ok(run.worktree?.reviewArtifactId);await api(who,'artifacts/'+run.worktree.reviewArtifactId);
        const promoted=await api<Run>(who,'runs/'+run.id+'/promote',{verificationDigest:receipt.digest});
        record('candidate '+p.name,{runId:run.id,billDigest:bill.digest,repo:bill.repositoryId,base:bill.baseCommit,commit:bill.candidateCommit,artifact:bill.artifactDigest,
            moduleObject:bill.modules[0].objectId,reviewReadIds:bill.reviewEvidenceIds,integration:bill.integrationTests,diffId:run.worktree.reviewArtifactId,promotedRef:promoted.worktree?.promotedRef});
        return {run,receipt,bill};
    };
    phase='first candidate, steering';const first=await runMission(a,one,chat,true);
    const endpoint='projects/'+one.id+'/candidates',body={module:'shared',runId:first.run.id,billDigest:first.bill.digest,expectedRevision:0};
    await api(viewer,endpoint);await api(viewer,endpoint,body,403);
    const publication=await api<{impacted:Array<{projectId:string;state:string}>}>(a,endpoint,body);
    assert.equal(publication.impacted.find(i=>i.projectId===two.id)?.state,'pending');record('viewer and pending integration',{viewerRead:true,viewerPublishStatus:403});
    phase='deploy A';await api(a,'runs/'+first.run.id+'/release',{verificationDigest:first.receipt.digest},202);const released=await wait(first.run.id);
    assert.equal(released.status,'succeeded',released.error);const published=await fetch(health);assert.equal(published.headers.get('x-yed1z-artifact'),first.bill.artifactDigest);
    record(phase,{runId:released.id,reportedDigest:published.headers.get('x-yed1z-artifact')});
    phase='second candidate';const second=await runMission(b,two,branchB,false);
    assert.equal(first.bill.modules[0].objectId,second.bill.modules[0].objectId);assert.notEqual(first.bill.digest,second.bill.digest);
    assert.notEqual(first.bill.integrationTests[0].evidenceId,second.bill.integrationTests[0].evidenceId);
    const integrated=await api<typeof publication>(a,endpoint,body);assert.equal(integrated.impacted.find(i=>i.projectId===two.id)?.state,'tested');record(phase,{independentTests:true});
    phase='wrong installed bytes and rollback';await writeFile(path.join(target,'inject'),'1');
    await api(b,'runs/'+second.run.id+'/release',{verificationDigest:second.receipt.digest},202);const stopped=await wait(second.run.id);
    assert.notEqual(stopped.status,'succeeded');const restored=await fetch(health);
    assert.equal(restored.headers.get('x-yed1z-artifact'),first.bill.artifactDigest);
    const previous=await readFile(path.join(target,'previous'),'utf8');assert.equal(await active(),previous);
    assert.equal(await (await fetch(health.replace('/health','/'))).text(),'export default 7;\n');
    record(phase,{runId:stopped.id,status:stopped.status,attempted:second.bill.artifactDigest,restored:restored.headers.get('x-yed1z-artifact'),healthStatus:restored.status});
}catch(error){failed=true;record('failed',{phase,error:(error instanceof Error?error.message:String(error)).slice(0,500).replace(/Bearer\s+[^\s"']+/ig,'Bearer [redacted]')});}
finally{
    await app?.close();await new Promise<void>(resolve=>healthServer.close(()=>resolve()));
    await writeFile(values.output,JSON.stringify({startedAt:start,finishedAt:new Date().toISOString(),scope:'Disposable coordinator state, physical local host, configured authenticated gateway model, disposable HTTP target, 2 real operator identities and 1 viewer.',model:values.model,node:process.version,ok:!failed,proofs},null,2)+'\n',{mode:0o600});
    await rm(root,{recursive:true,force:true});
}
if(failed)process.exitCode=1;
