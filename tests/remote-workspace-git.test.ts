import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { GitSyncReceipt, Project } from '../src/contracts.ts';
import { executeRemote } from '../src/execution/remote.ts';
import { RunnerJournal } from '../src/execution/runner-journal.ts';
import { hash } from '../src/util.ts';
import { gitIntent } from '../src/execution/remote-git-types.ts';
import { inspectRemoteGit } from '../src/remote-workspace-git.ts';
import type { ExecutionTarget } from '../src/execution/types.ts';

const git=(cwd:string,...args:string[])=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
test('remote Git: real node runner and smart HTTP preserve personal accounts, CAS, durable quarantine and reconciliation',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'yed1z-remote-git-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const projects=path.join(root,'workspaces'),seed=path.join(root,'seed'),remotes=path.join(root,'remotes'),journalPath=path.join(root,'journal');
  for(const dir of ['one','two','denied','alias'])await mkdir(path.join(projects,dir),{recursive:true});
  await mkdir(seed);await mkdir(path.join(remotes,'org'),{recursive:true});
  const bare=path.join(remotes,'org','demo.git');
  git(root,'init','--bare','--initial-branch=main',bare);git(bare,'config','http.receivepack','true');
  git(seed,'init','--initial-branch=main');await writeFile(path.join(seed,'readme'),'first');git(seed,'add','.');git(seed,'commit','-m','first');git(seed,'push',bare,'main');
  const initial=git(seed,'rev-parse','HEAD'),accounts:string[]=[];
  const server=createServer(async(req,res)=>{
    const account=Buffer.from((req.headers.authorization??'').slice(6),'base64').toString();
    if(!['alice:token-first','bob:token-second'].includes(account)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="fixture"'});res.end();return;}
    accounts.push(account.split(':')[0]);const url=new URL(req.url!,'http://localhost'),chunks:Buffer[]=[];
    for await(const chunk of req)chunks.push(chunk);
    const body=Buffer.concat(chunks),cgi=spawnSync('git',['http-backend'],{input:body,maxBuffer:8_000_000,env:{PATH:process.env.PATH,GIT_PROJECT_ROOT:remotes,GIT_HTTP_EXPORT_ALL:'1',PATH_INFO:url.pathname,QUERY_STRING:url.search.slice(1),REQUEST_METHOD:req.method,CONTENT_TYPE:req.headers['content-type']??'',REMOTE_USER:account.split(':')[0],CONTENT_LENGTH:String(body.length)}});
    const split=cgi.stdout.indexOf('\r\n\r\n');if(split<0){res.writeHead(500);res.end();return;}
    let status=200;const headers:Record<string,string>={};
    for(const line of cgi.stdout.subarray(0,split).toString().split('\r\n')){const i=line.indexOf(':'),key=line.slice(0,i),value=line.slice(i+1).trim();if(key==='Status')status=Number(value.split(' ')[0]);else headers[key]=value;}
    res.writeHead(status,headers);res.end(cgi.stdout.subarray(split+4));
  });
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise<void>(r=>server.close(()=>r())));
  const address=server.address();assert.ok(address&&typeof address==='object');const origin='http://127.0.0.1:'+address.port,repository=origin+'/org/demo.git';
  const target:ExecutionTarget={id:'remote',nodeId:'ssh-node',kind:'ssh',sshHost:'fixture-host',workspaceRoot:projects,resourceMachineId:'fixture-physical-node',runnerStateDirectory:journalPath,commands:[]};
  const nodeConfig=path.join(root,'node.json'),runner=path.resolve(import.meta.dirname,'../src/execution/runner-entry.ts');
  await writeFile(nodeConfig,JSON.stringify({targets:[target]}));
  const loseResult=path.join(root,'lose-result'),argvLeak=path.join(root,'argv-leak'),pauseMerge=path.join(root,'pause-merge'),mergeApplied=path.join(root,'merge-applied');
  const shim=`#!${process.execPath}
const cp=require('child_process'),fs=require('fs'),rl=require('readline');
if(process.argv.some(v=>/token-first|token-second|Authorization/.test(v))){fs.writeFileSync(${JSON.stringify(argvLeak)},'leaked');process.exit(2);}
const child=cp.spawn(${JSON.stringify(process.execPath)},[${JSON.stringify(runner)},'--config',${JSON.stringify(nodeConfig)},'--target','remote'],{stdio:['pipe','pipe','pipe']});
let mutation=false,lost=false;
rl.createInterface({input:process.stdin}).on('line',line=>{const f=JSON.parse(line);if(f.type==='start')mutation=f.operation.kind==='git-sync';child.stdin.write(line+'\\n');}).on('close',()=>child.stdin.end());
rl.createInterface({input:child.stdout}).on('line',line=>{const f=JSON.parse(line);if(f.type==='result'&&mutation&&fs.existsSync(${JSON.stringify(loseResult)})){lost=true;child.stdin.end();return;}process.stdout.write(line+'\\n');if(f.type==='result')child.stdin.end();});
child.stderr.pipe(process.stderr);child.on('close',code=>process.exit(lost?1:code??1));
`;
  await writeFile(path.join(root,'ssh'),shim,{mode:0o700});
  const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim();
  await writeFile(path.join(root,'git'),'#!/bin/sh\ncase "$PWD" in '+JSON.stringify(projects)+'*) if [ -n "$YED1Z_GIT_HEADER" ]; then touch '+JSON.stringify(argvLeak)+'; exit 1; fi;; esac\ncase "$*" in *token-first*|*token-second*|*"Authorization: Basic"*) touch '+JSON.stringify(argvLeak)+'; exit 1;; esac\ncase "$*" in *"merge --ff-only"*) if [ -f '+JSON.stringify(pauseMerge)+' ]; then '+JSON.stringify(realGit)+' "$@" || exit 1; touch '+JSON.stringify(mergeApplied)+'; while [ -f '+JSON.stringify(pauseMerge)+' ]; do sleep 0.1; done; exit 0; fi;; esac\nexec '+JSON.stringify(realGit)+' "$@"\n',{mode:0o700});
  const oldPath=process.env.PATH;process.env.PATH=root+path.delimiter+oldPath;t.after(()=>{process.env.PATH=oldPath;});
  const app=new Application({directory:path.join(root,'state'),config:{...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],providers:[],targets:[target],gitOrigins:[origin]}});
  const alice=app.store.createUser('alice','operator'),bob=app.store.createUser('bob','operator'),viewer=app.store.createUser('viewer','viewer');
  const project=app.store.put<Project>('project',{id:'remote-project',ownerId:alice.user.id,memberIds:[bob.user.id,viewer.user.id],targetId:target.id,workspace:'one',name:'SSH Git',description:'',routes:{},verifyRecipeIds:[],createdAt:'2026',updatedAt:'2026'});
  const base='http://127.0.0.1:'+await app.listen();t.after(()=>app.close());
  const api=async(method:string,url:string,data?:unknown,token=alice.token)=>{
    const result=await fetch(base+url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
    return {status:result.status,data:await result.json() as any};
  };
  const url='/api/projects/'+project.id+'/git',sync=(action:string,profileId:string,extra={})=>api('POST',url+'/sync',{action,profileId,...extra});
  const first=(await api('POST','/api/git-profiles',{label:'First',origin,username:'alice',token:'token-first'})).data;
  const second=(await api('POST','/api/git-profiles',{label:'Second',origin,username:'bob',token:'token-second'})).data;
  assert.equal((await api('POST',url+'/profile',{profileId:first.id})).status,200);
  assert.equal((await api('GET',url)).data.checkout.state,'empty');
  assert.equal((await api('GET',url,undefined,bob.token)).data.profiles.length,0);
  assert.equal((await api('POST',url+'/profile',{profileId:first.id},bob.token)).status,404);
  assert.equal((await api('POST',url+'/sync',{action:'clone',profileId:first.id,repository,branch:'main'},viewer.token)).status,403);
  const clone=await sync('clone',first.id,{repository,branch:'main'});assert.equal(clone.status,200,JSON.stringify(clone.data));assert.equal(clone.data.head,initial);
  assert.equal(git(path.join(projects,'one'),'rev-parse','HEAD'),initial);
  assert.equal((await api('GET',url)).data.checkout.repository,repository);
  assert.equal((await sync('inspect',first.id)).data.remoteHead,initial);
  await writeFile(path.join(seed,'readme'),'second');git(seed,'add','.');git(seed,'commit','-m','second');git(seed,'push',bare,'main');const next=git(seed,'rev-parse','HEAD');
  assert.equal((await sync('pull',first.id,{branch:'main',repository,expectedHead:'0'.repeat(40)})).data.code,'GIT_CHANGED');
  const fetched=await sync('fetch',first.id,{branch:'main',repository,expectedHead:initial});assert.equal(fetched.status,200,JSON.stringify(fetched.data));
  assert.equal(git(path.join(projects,'one'),'rev-parse','HEAD'),initial);assert.equal(git(path.join(projects,'one'),'rev-parse','refs/remotes/origin/main'),next);
  const pull=await sync('pull',first.id,{branch:'main',repository,expectedHead:initial});assert.equal(pull.status,200,JSON.stringify(pull.data));assert.equal(pull.data.head,next);
  await api('POST',url+'/profile',{profileId:second.id});
  await writeFile(path.join(projects,'one','readme'),'third');
  assert.equal((await sync('pull',second.id,{branch:'main',repository,expectedHead:next})).data.code,'GIT_DIRTY');
  git(path.join(projects,'one'),'add','.');git(path.join(projects,'one'),'commit','-m','third');const third=git(path.join(projects,'one'),'rev-parse','HEAD');
  assert.equal((await sync('push',second.id,{branch:'main',repository,expectedHead:third,expectedRemoteHead:next})).data.code,'GIT_CONFIRM');
  const push=await sync('push',second.id,{branch:'main',repository,expectedHead:third,expectedRemoteHead:next,confirm:true});assert.equal(push.status,200,JSON.stringify(push.data));assert.equal(git(bare,'rev-parse','main'),third);assert.ok(accounts.includes('bob'));
  // A completed node mutation whose reply is lost stays quarantined centrally;
  // the persisted node receipt proves the actual version and process termination.
  await writeFile(path.join(seed,'readme'),'fourth');git(seed,'fetch',bare,'main');git(seed,'reset','--hard','FETCH_HEAD');await writeFile(path.join(seed,'readme'),'fourth');git(seed,'add','.');git(seed,'commit','-m','fourth');git(seed,'push',bare,'main');const fourth=git(seed,'rev-parse','HEAD');
  await writeFile(loseResult,'lose');
  const lost=await sync('pull',second.id,{branch:'main',repository,expectedHead:third});assert.equal(lost.data.code,'GIT_UNCERTAIN');
  await rm(loseResult);
  const receipt=app.store.all<GitSyncReceipt>('git-operation').find(r=>r.status==='uncertain')!;assert.ok(receipt.remote);
  await assert.rejects(app.orchestrator.assertWorkspaceWritable({...project,id:'another-project'}),{code:'RESOURCE_QUARANTINED'});
  await app.orchestrator.assertWorkspaceWritable({...project,id:'disjoint',workspace:'two'});
  assert.equal((await api('GET',url)).data.checkout.head,fourth,'inspection is allowed during quarantine');
  assert.equal((await sync('reconcile',second.id,{operationId:receipt.id,note:'Observed exact commit and node receipt.'})).data.code,'GIT_EXECUTOR');
  // A new controller generation can reconcile the old receipt, while the old
  // controller must remain fenced rather than requiring a generation rollback.
  target.runnerGeneration=2;app.config.targets[0]!.runnerGeneration=2;await writeFile(nodeConfig,JSON.stringify({targets:[target]}));
  const reconciled=await sync('reconcile',second.id,{operationId:receipt.id,executorStopped:true,note:'Observed exact commit and stopped runner in the node journal.'});
  assert.equal(reconciled.status,200,JSON.stringify(reconciled.data));await app.orchestrator.assertWorkspaceWritable(project);
  // Revocation after approval cannot write, and the runner holds the resource
  // across new connections until explicit receipt reconciliation.
  let revoked=false;
  const auth='Authorization: Basic '+Buffer.from('alice:token-first').toString('base64');
  const operation={kind:'git-sync' as const,action:'clone' as const,origins:[origin],repository,branch:'main',profileId:first.id,auth,expectedHead:'',expectedRemoteHead:fourth,expected:fourth};
  await assert.rejects(executeRemote({target,workspace:'denied',operation,operationId:'git-revoked',signal:AbortSignal.timeout(15000),assertWritable:async()=>{if(revoked)throw new Error('revoked');},
    approve:async approval=>{assert.equal(approval.digest,hash(JSON.stringify(gitIntent(operation))));assert.equal(approval.detail.includes('Authorization'),false);revoked=true;return true;}}),{code:'REMOTE_UNCERTAIN'});
  await assert.rejects(readFile(path.join(projects,'denied','.git','HEAD')),{code:'ENOENT'});
  const journal=new RunnerJournal(journalPath,[projects]);
  const revokedReceipt=journal.get('git-revoked');assert.ok(revokedReceipt);assert.ok(['running','uncertain','denied'].includes(revokedReceipt.state));
  const persisted=JSON.stringify(app.store.all('git-operation'))+JSON.stringify(journal.db.prepare('SELECT body FROM receipts').all());
  assert.equal(/token-first|token-second|Authorization|YWxpY2U6dG9rZW4tZmlyc3Q/.test(persisted),false);
  journal.close();await assert.rejects(readFile(argvLeak),{code:'ENOENT'});

  // Lose SSH after merge applied but before its process completes. The detached
  // Git process group is recorded before dispatch and remains an admission fence.
  await writeFile(path.join(seed,'readme'),'fifth');git(seed,'add','.');git(seed,'commit','-m','fifth');git(seed,'push',bare,'main');const fifth=git(seed,'rev-parse','HEAD');
  await writeFile(pauseMerge,'pause');
  const cancellation=new AbortController(), interrupted=executeRemote({target,workspace:'one',operation:{...operation,action:'pull',expectedHead:fourth,expectedRemoteHead:fifth,expected:fifth},
    operationId:'git-interrupted',signal:cancellation.signal,approve:async()=>true}).catch(error=>error);
  const deadline=Date.now()+10000;
  while(!existsSync(mergeApplied)&&Date.now()<deadline)await delay(20);
  assert.ok(existsSync(mergeApplied));cancellation.abort();
  assert.equal((await interrupted).code,'REMOTE_UNCERTAIN');await rm(pauseMerge);
  const observeNode=()=>executeRemote({target,workspace:'one',operation:{kind:'receipt',operationId:'git-interrupted'},signal:AbortSignal.timeout(10000),approve:async()=>false});
  let interruptedReceipt=(await observeNode()).data as any;
  for(let i=0;i<100&&interruptedReceipt.state==='running';i++){await delay(20);interruptedReceipt=(await observeNode()).data;}
  assert.equal(interruptedReceipt.state,'uncertain');assert.ok(interruptedReceipt.processes.length>0);
  await assert.rejects(executeRemote({target,workspace:'one',operation:{kind:'write',path:'forbidden.md',content:'blocked'},signal:AbortSignal.timeout(10000),approve:async()=>true}),{code:'RESOURCE_QUARANTINED'});
  const observed=await inspectRemoteGit(target,'one',[origin],AbortSignal.timeout(10000));assert.equal(observed.checkout.head,fifth);
  const refused=await sync('fetch',second.id,{repository,branch:'main',expectedHead:fifth});assert.equal(refused.data.code,'RESOURCE_QUARANTINED');
  assert.equal(app.store.all<GitSyncReceipt>('git-operation').some(receipt=>receipt.status==='uncertain'),false,'a proved pre-admission refusal must not create an unreconcilable second quarantine');
  assert.ok(app.store.all<GitSyncReceipt>('git-operation').some(receipt=>receipt.note?.includes('rejected admission')));

  assert.equal((await executeRemote({target,workspace:'two',operation:{kind:'write',path:'allowed.md',content:'disjoint'},signal:AbortSignal.timeout(10000),approve:async()=>true})).ok,true);
  await executeRemote({target,workspace:'one',operation:{kind:'reconcile_receipt',operationId:'git-interrupted',executorStopped:true,actorId:alice.user.id,outcome:'applied',note:'The expected commit is present and the recorded runner and Git process groups have stopped.'},signal:AbortSignal.timeout(10000),approve:async()=>false});
  assert.equal((await executeRemote({target,workspace:'one',operation:{kind:'write',path:'after-reconciliation.md',content:'unblocked'},signal:AbortSignal.timeout(10000),approve:async()=>true})).ok,true);
  await assert.rejects(executeRemote({target:{...target,runnerGeneration:1},workspace:'one',operation:{kind:'snapshot'},signal:AbortSignal.timeout(10000),approve:async()=>false}),/generation differs/);
  await assert.rejects(inspectRemoteGit({...target,resourceMachineId:'wrong-machine'},'one',[origin],AbortSignal.timeout(10000)),{code:'GIT_MAPPING'});
});

test('old SSH runners reject Git and explorer before transmitting the operation or credential',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'yed1z-git-protocol-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const marker=path.join(root,'operation-transmitted');
  const installOldRunner=(features:string[]=[])=>{
    const capabilities=['durable-receipts','workspace-admission','artifact-snapshot','version-health','step-receipts',...features];
    return writeFile(path.join(root,'ssh'),`#!${process.execPath}
const fs=require('fs');
require('readline').createInterface({input:process.stdin}).on('line',line=>{
  const frame=JSON.parse(line);
  if(frame.type==='hello') process.stdout.write(JSON.stringify({type:'hello',protocol:2,generation:1,capabilities:${JSON.stringify(capabilities)}})+'\\n');
  else fs.writeFileSync(${JSON.stringify(marker)},'sent');
});
`,{mode:0o700});
  };
  await installOldRunner();
  const prior=process.env.PATH;process.env.PATH=root+path.delimiter+prior;t.after(()=>{process.env.PATH=prior;});
  const target:ExecutionTarget={id:'old',nodeId:'node',kind:'ssh',sshHost:'fixture',workspaceRoot:root,commands:[]};
  const common={target,signal:AbortSignal.timeout(10000),approve:async()=>false};
  await assert.rejects(executeRemote({...common,operation:{kind:'git-observe',origins:['https://github.com'],repository:'https://github.com/org/repo.git',branch:'main',auth:'Authorization: Basic Zml4dHVyZTpzZWNyZXQ='}}),/capabilities/);
  await assert.rejects(executeRemote({...common,operation:{kind:'browse-directory'}}),/capabilities/);
  await assert.rejects(readFile(marker),{code:'ENOENT'});
  // An older runner may understand normal Explorer calls while ignoring the admin flag.
  await installOldRunner(['workbench-read','workbench-scan','workbench-scan-path-v1']);
  await assert.rejects(executeRemote({...common,operation:{kind:'browse-directory',view:'explorer',adminBrowse:true,path:'repo/build'}}),/capabilities/);
  await assert.rejects(executeRemote({...common,operation:{kind:'scan-workbench',view:'explorer',adminBrowse:true,path:'repo/dist',query:'image'}}),/capabilities/);
  await assert.rejects(executeRemote({...common,operation:{kind:'inspect-file',adminBrowse:true,path:'repo/build/image.png'}}),/capabilities/);
  await assert.rejects(readFile(marker),{code:'ENOENT'});
  await writeFile(path.join(root,'ssh'),`#!${process.execPath}\nrequire('readline').createInterface({input:process.stdin}).on('line',line=>{const frame=JSON.parse(line);process.stdout.write(JSON.stringify(frame.type==='hello'?{type:'hello',protocol:2,generation:1,capabilities:['durable-receipts','workspace-admission','artifact-snapshot','version-health','step-receipts','remote-git-v1']}:{type:'error',error:'Navigation root is not writable.',code:'WORKSPACE_SCOPE',effectDispatched:false})+'\\n');});\n`,{mode:0o700});
  await assert.rejects(executeRemote({...common,operation:{kind:'prepare'}}),{code:'WORKSPACE_SCOPE',effectDispatched:false});
});
