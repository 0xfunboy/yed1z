/** Real gateway inference, disposable coordinator/users/Git worktrees, no app deployment.
 * HTTP overlap measures requests in flight; it does not assert concurrent GPU kernels.
 * Run explicitly with --model, --token-file and --output. Never prints credentials. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { complete } from '../src/adapters/inference.ts';
import type { Account, Conversation, Evidence, Project, Run } from '../src/contracts.ts';
import { defaultConfig } from '../src/config.ts';
import { sha256 } from '../src/execution/workspace.ts';
import type { RunAccessView } from '../src/run-access.ts';
import { Application } from '../src/server.ts';
import type { TaskMessage, TeamProfile } from '../src/team-contracts.ts';

const {values}=parseArgs({options:{model:{type:'string'},output:{type:'string'},'token-file':{type:'string'},url:{type:'string',default:'http://127.0.0.1:8081/v1'}}});
assert(values.model && values.output && values['token-file'],'Required: --model exact-gateway-model --token-file private-path --output report.json');
const inference=new URL(values.url!);
assert(inference.protocol==='https:' || inference.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(inference.hostname),'Use HTTPS or HTTP loopback');
const secret=(await readFile(values['token-file'],'utf8')).trim();assert(secret,'Empty credential file');
const root=await mkdtemp(path.join(os.tmpdir(),'yed1z-team-rc6-'));await chmod(root,0o700);
const workspace=path.join(root,'workspaces'),state=path.join(root,'state');await Promise.all([mkdir(workspace),mkdir(state)]);
const startedAt=new Date().toISOString(),start=performance.now(),proofs:Array<{step:string;at:string;data:unknown}>=[];
const record=(step:string,data:unknown)=>{proofs.push({step,at:new Date().toISOString(),data});console.log(step);};
const redact=(error:unknown)=>String(error instanceof Error?error.message:error).split(secret).join('[redacted]').replace(/Bearer\s+[^\s"']+/igu,'Bearer [redacted]').slice(0,700);
const oracle={'frontend.json':'{"component":"frontend","ready":true}\n','backend.json':'{"component":"backend","ready":true}\n'};
const intervals:Array<{role:string;startMs:number;endMs?:number;ok?:boolean;tools?:string[];textSha256?:string;error?:string;metrics?:unknown}>=[];
let activeWriters=0,peakWriterRequests=0,peakWorkerTasks=0,phase='setup',app:Application|undefined,runId:string|undefined,failed=false;
const exec=promisify(execFile);
try {
    const config=defaultConfig();
    config.bind='127.0.0.1';config.port=0;config.inferenceListener=undefined;config.demo=false;config.telemetryIntervalMs=300000;
    config.nodes=[{id:'canary',label:'Disposable local execution',kind:'server',capabilities:['execution']}];config.links=[];config.resourceGroups=[];
    config.providers=[{id:'live',label:'Authenticated live gateway',kind:'openai-compatible',enabled:true,tag:'cloud',baseUrl:inference.href,
        maxConcurrent:2,sharedAccount:true,nodeIds:[],resourceGroupIds:[],models:[{model:values.model,label:'Operator-selected Qwen',capabilities:['chat','tools'],contextWindow:64000}]}];
    config.targets=[{id:'canary-host',nodeId:'canary',workspaceRoot:workspace,kind:'local',commands:[{id:'combined-oracle',label:'Verify both integrated files byte for byte',verification:true,
        argv:[process.execPath,'-e','const fs=require("node:fs"),a=require("node:assert/strict");for(const [name,text] of Object.entries(JSON.parse(process.argv[1])))a.equal(fs.readFileSync(name,"utf8"),text);console.log("COMBINED_CANDIDATE_VERIFIED");',JSON.stringify(oracle)]}],deployments:[]}];
    app=new Application({config,directory:state,complete:async request=>{
        const role=request.messages.find(message=>message.role==='system')?.content.match(/Your role: ([a-z]+)/u)?.[1]??'unknown';
        const interval:typeof intervals[number]={role,startMs:Math.round(performance.now()-start)};intervals.push(interval);
        if(role==='coder'){activeWriters++;peakWriterRequests=Math.max(peakWriterRequests,activeWriters);}
        try {
            const response=await complete(request);interval.ok=true;interval.tools=response.toolCalls?.map(call=>call.name);interval.textSha256=sha256(response.text);interval.metrics=response.metrics;
            return response;
        } catch(error){interval.ok=false;interval.error=redact(error);throw error;}
        finally {interval.endMs=Math.round(performance.now()-start);if(role==='coder')activeWriters--;}
    }});
    const coordinator=app;
    const a=app.store.createUser('Canary owner','operator'),b=app.store.createUser('Canary collaborator','operator'),viewer=app.store.createUser('Canary viewer','viewer');
    app.catalog.seed(a.user);
    const account=app.store.all<Account>('account').find(account=>account.providerId==='live');assert(account);
    app.store.setSecret(account.id,secret);app.store.put('account',{...account,hasSecret:true});
    const route=app.catalog.models(a.user).find(route=>route.providerId==='live');assert(route);
    const port=await app.listen();
    const api=async<T>(who:typeof a,endpoint:string,method='GET',data?:unknown,expected=200):Promise<T>=>{
        const response=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{method,headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
        const value=await response.json() as {code?:string;error?:string};
        assert.equal(response.status,expected,endpoint+' '+String(value.code??'')+' '+String(value.error??''));return value as T;
    };
    const p=await api<Project>(a,'projects','POST',{name:'RC6 isolated two-writer canary',memberIds:[b.user.id,viewer.user.id],targetId:'canary-host',workspaceIsolation:'git-worktree',verifyRecipeIds:['combined-oracle'],
        releaseProfile:{label:'RC6 two-file contract',modules:[{name:'frontend',path:'frontend.json'},{name:'backend',path:'backend.json'}],reviewPaths:Object.keys(oracle)},
        routes:{primary:route.id,coder:route.id,reviewer:route.id}},201);
    const cwd=path.join(workspace,p.workspace!);
    const git=(...args:string[])=>exec('git',['-c','user.name=RC6 Canary','-c','user.email=canary@localhost',...args],{cwd});
    await git('init','-q');await writeFile(path.join(cwd,'README.md'),'Disposable RC6 live canary. Sources outside this temporary repository are out of scope.\n');
    await git('add','README.md');await git('commit','-qm','Initialize isolated canary');
    const profile=await api<TeamProfile>(a,'projects/'+p.id+'/team-profile','PUT',{expectedVersion:0,limits:{maxTasks:2,maxParallel:2,maxWriterParallel:2,maxModelCalls:16,maxOutputTokens:24000,maxDurationMs:600000,planRepairAttempts:1},
        roles:Object.entries(oracle).map(([file,content])=>({id:file.split('.')[0],name:file.startsWith('front')?'Frontend developer':'Backend developer',authority:'write',
            instructions:'Own only '+file+'. Create exactly the bytes encoded by this JSON string: '+JSON.stringify(content)+'. Use write_file, then read_file to inspect your file. Do not modify the other developer file. No terminal commands. Return a short factual completion report.',
            modelRouteIds:[route.id],tools:['list_files','read_file','search_files','write_file','apply_patch'],maxToolRounds:6,mayDelegate:false}))});
    assert.equal(profile.version,1);
    await api(viewer,'projects/'+p.id+'/team-profile');
    await api(viewer,'projects/'+p.id+'/team-profile','PUT',{expectedVersion:1,roles:profile.roles},403);
    record('custom team configured',{profileVersion:profile.version,roles:profile.roles.map(role=>({id:role.id,name:role.name,authority:role.authority})),limits:profile.limits,viewerProfileWrite:403});
    const conversation=await api<Conversation>(a,'conversations','POST',{projectId:p.id,routeId:route.id},201);
    coordinator.store.events.on('event',event=>{
        if(!runId||event.runId!==runId)return;
        const run=coordinator.store.require<Run>('run',runId);
        peakWorkerTasks=Math.max(peakWorkerTasks,run.tasks.filter(task=>task.role==='coder'&&task.status==='running').length);
    });
    phase='live two-writer mission';
    const initial=await api<Run>(a,'conversations/'+conversation.id+'/messages','POST',{mode:'mission',routeId:route.id,maxParallel:2,maxIterations:1,permissions:{write:true,commands:false,deploy:false},
        text:'Implement exactly two independent files, using the configured Frontend developer and Backend developer roles. The planner MUST produce exactly TWO tasks: role frontend for frontend.json and role backend for backend.json, each with dependsOn: []. No combined task and no dependencies between them. No research task. The coordinator will give each writer its own Git worktree and integrate them. Acceptance oracle for file bytes (JSON map of filename to exact UTF-8 text): '+JSON.stringify(oracle)+'. Each writer MUST call write_file for its assigned file and then read_file to inspect it. Do not edit README.md. Do not run terminal commands. The independent reviewer MUST read BOTH frontend.json and backend.json with read_file from the common worktree and verify the exact contents before returning its approved JSON. Executable tests belong to the controller, and deployment is forbidden.'},202);
    runId=initial.id;
    let grants=await api<RunAccessView>(a,'runs/'+runId+'/grants','PUT',{expectedRevision:0,grants:[{userId:b.user.id,capabilities:['view','steer']},{userId:viewer.user.id,capabilities:['view']}]});
    await api(b,'runs/'+runId);await api(viewer,'runs/'+runId);
    await api(viewer,'runs/'+runId+'/pause','POST',{expectedUpdatedAt:initial.updatedAt},403);
    record('co-control granted',{runId,grantRevision:grants.revision,operatorView:true,viewerView:true,viewerSteer:403});
    const stateOfRun=()=>coordinator.store.require<Run>('run',runId!);
    const deadline=Date.now()+600000;
    while(!stateOfRun().tasks.some(task=>task.roleId) && coordinator.orchestrator.active.has(runId)) {
        assert(Date.now()<deadline,'Timed out waiting for admitted workers');await new Promise(resolve=>setTimeout(resolve,200));
    }
    const worker=stateOfRun().tasks.find(task=>task.roleId);assert(worker,'Planner did not admit any configured worker');
    let mailbox:TaskMessage|undefined;
    for(let attempt=0;attempt<10&&!mailbox;attempt++) {
        const visible=await api<Run>(b,'runs/'+runId);
        try {mailbox=await api<TaskMessage>(b,'runs/'+runId+'/tasks/'+worker.id+'/messages','POST',{expectedUpdatedAt:visible.updatedAt,text:'Keep the exact per-file byte oracle and leave executable verification to the controller.',idempotencyKey:'collaborator-confirm-oracle'},201);}
        catch(error){if(!redact(error).includes('RUN_CHANGED'))throw error;}
    }
    assert(mailbox,'Could not submit collaborator steering against a current revision');assert.equal(mailbox.senderUserId,b.user.id);
    grants=await api<RunAccessView>(a,'runs/'+runId+'/grants','PUT',{expectedRevision:grants.revision,grants:[{userId:b.user.id,capabilities:['view']},{userId:viewer.user.id,capabilities:['view']}]});
    await api(b,'runs/'+runId+'/tasks/'+worker.id+'/messages','POST',{expectedUpdatedAt:stateOfRun().updatedAt,text:'Denied after revocation',idempotencyKey:'revoked-steering'},403);
    await api(viewer,'runs/'+runId+'/tasks/'+worker.id+'/messages','POST',{expectedUpdatedAt:stateOfRun().updatedAt,text:'Denied viewer steering',idempotencyKey:'viewer-steering'},403);
    grants=await api<RunAccessView>(a,'runs/'+runId+'/grants','PUT',{expectedRevision:grants.revision,grants:[]});
    await api(b,'runs/'+runId,'GET',undefined,404);await api(viewer,'runs/'+runId,'GET',undefined,404);
    record('steering and revocation',{messageId:mailbox.id,attributedToCollaborator:true,revokedSteer:403,viewerMessage:403,revokedOperatorView:404,revokedViewerView:404,grantRevision:grants.revision});
    while(coordinator.orchestrator.active.has(runId)) {
        assert(Date.now()<deadline,'Timed out waiting for complete live mission');await new Promise(resolve=>setTimeout(resolve,250));
    }
    const run=stateOfRun(),writers=run.tasks.filter(task=>task.roleId),bill=run.verification?.deliveryBill;
    record('mission outcome',{runId,status:run.status,phase:run.phase,error:run.error?redact(run.error):undefined,writerCount:writers.length,peakWorkerTasks,peakWriterRequests,
        tasks:run.tasks.map(task=>({id:task.id,role:task.role,roleId:task.roleId,status:task.status,attempts:task.attempts?.length,error:task.error?redact(task.error):undefined,base:task.worktree?.baseCommit,candidate:task.worktree?.candidateCommit,integrated:task.worktree?.integratedCommit})),
        budget:run.budget,reservations:run.taskCallReservations,integration:run.integration,verificationPassed:run.verificationPassed,
        bill:bill?{digest:bill.digest,base:bill.baseCommit,candidate:bill.candidateCommit,artifact:bill.artifactDigest,reviewReadIds:bill.reviewEvidenceIds,integrationTests:bill.integrationTests}:undefined});
    assert.equal(writers.length,2,'Parallel-writer canary NOT verified: planner did not admit exactly two workers');
    assert.deepEqual(writers.map(task=>task.roleId).sort(),['backend','frontend']);
    assert.equal(run.ownerId,a.user.id,'Collaborator steering changed the execution owner');
    assert.equal(run.status,'succeeded',run.error);assert(run.verificationPassed&&bill,'No verified common artifact');
    assert.equal(peakWorkerTasks,2,'Did not observe two active workers');assert.equal(peakWriterRequests,2,'Did not observe overlapping real writer HTTP requests');
    assert.equal(run.integration?.filter(receipt=>receipt.state==='integrated').length,2);
    assert(writers.every(task=>task.attempts?.length===1&&task.worktree?.integratedCommit),'A writer was replayed or not integrated');
    assert.equal(new Set(writers.map(task=>task.worktree!.workspace)).size,2);
    assert.equal(run.budget.callsUsed,intervals.length);assert(run.budget.callsUsed<=run.budget.maxModelCalls);
    assert.equal(Object.keys(run.taskCallReservations??{}).length,0);
    assert.equal(bill.integrationTests.length,1);assert(bill.reviewEvidenceIds.length>=2);
    const reads=bill.reviewEvidenceIds.map(id=>coordinator.store.require<Evidence>('evidence',id));
    assert(reads.every(evidence=>evidence.ok&&evidence.title==='read_file'));
    const bytes=[];
    for(const [file,content] of Object.entries(oracle)) {
        const actual=await readFile(path.join(workspace,run.worktree!.workspace,file),'utf8');assert.equal(actual,content);
        bytes.push({file,bytes:Buffer.byteLength(actual),sha256:sha256(actual)});
    }
    record('verified common bytes',{files:bytes,actualReviewReads:reads.map(evidence=>({id:evidence.id,taskId:evidence.taskId,title:evidence.title})),mailboxAcknowledged:!!coordinator.store.require<TaskMessage>('task-message',mailbox.id).acknowledgedAt,
        independentWorktrees:true,noWriterReplay:true,noDeploymentConfigured:true,coordinatorOwnerUnchanged:run.ownerId===a.user.id});
} catch(error) {
    failed=true;record('failed',{phase,error:redact(error)});
    if(app&&runId) {
        const run=app.store.require<Run>('run',runId);
        record('failure state',{status:run.status,phase:run.phase,budget:run.budget,peakWorkerTasks,peakWriterRequests,
            tasks:run.tasks.map(task=>({id:task.id,role:task.role,roleId:task.roleId,status:task.status,attempts:task.attempts?.length,error:task.error?redact(task.error):undefined})),integration:run.integration,
            evidence:app.store.all<Evidence>('evidence').filter(evidence=>evidence.runId===runId).map(evidence=>({id:evidence.id,title:evidence.title,ok:evidence.ok,kind:evidence.kind}))});
    }
} finally {
    await app?.close();
    const sourceFiles=['src/orchestrator.ts','src/orchestration/agent-execution.ts','src/orchestration/task-dispatch.ts','src/orchestration/team-runtime.ts','src/run-access.ts'];
    const sources=await Promise.all(sourceFiles.map(async file=>({file,sha256:sha256(await readFile(new URL('../'+file,import.meta.url),'utf8'))})));
    await writeFile(values.output,JSON.stringify({startedAt,finishedAt:new Date().toISOString(),ok:!failed,model:values.model,node:process.version,
        scope:'Real configured gateway inference; disposable coordinator, 2 operator identities and viewer, local isolated Git writer worktrees. No production-state changes or application deployment. In-flight HTTP overlap does not prove GPU kernel parallelism.',
        sources,peakWorkerTasks,peakWriterRequests,intervals,proofs,
        ...(failed?{privateFailureState:root,privateFailureStateWarning:'Private diagnostic state may contain encrypted gateway credentials. Do not publish or package this directory.'}:{})},null,2)+'\n',{mode:0o600});
    if(!failed)await rm(root,{recursive:true,force:true});
}
if(failed)process.exitCode=1;
