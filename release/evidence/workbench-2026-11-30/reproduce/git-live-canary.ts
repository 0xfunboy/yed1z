import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Application } from '/home/funboy/Gateway/src/server.ts';
import { defaultConfig } from '/home/funboy/Gateway/src/config.ts';
import { executeRemote, sshArguments, quoteRemote } from '/home/funboy/Gateway/src/execution/remote.ts';
import type { ExecutionTarget } from '/home/funboy/Gateway/src/execution/types.ts';
import type { GitSyncReceipt, Project } from '/home/funboy/Gateway/src/contracts.ts';

const args=process.argv.slice(2), arg=(key:string)=>{const i=args.indexOf(key);return i<0?undefined:args[i+1];};
const staging='/tmp/yed1z-workbench-20261130.k627YYZA', targetId=arg('--target-id'), workspace=arg('--workspace');
assert.ok(targetId&&workspace,'Required --target-id and --workspace');
assert.match(workspace,/^(?:[a-zA-Z0-9_-]+\/)*workbench-canary-20261130[a-zA-Z0-9_-]*$/);
const loaded=JSON.parse(await readFile(arg('--targets')??path.join(staging,'targets-staged.json'),'utf8'));
const targets:ExecutionTarget[]=Array.isArray(loaded)?loaded:loaded.targets;
const target=targets.find(t=>t.id===targetId);assert.ok(target&&target.kind==='ssh'&&target.resourceMachineId);
const directory=await mkdtemp(path.join(staging,'git-'+targetId.replace(/[^a-zA-Z0-9_-]/g,'_')+'-'));
const report:any={startedAt:new Date().toISOString(),targetId,sshHost:target.sshHost,workspace,runnerGeneration:target.runnerGeneration??1,resourceMachineId:target.resourceMachineId,
  coordinatorCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:'/home/funboy/Gateway',encoding:'utf8'}).trim(),
  mode:'actual SSH to configured node; real Git smart HTTP fixture via private SSH reverse tunnel; isolated coordinator state; fixture credentials only',checks:[],inferenceCalls:0};
const check=(name:string,value:unknown=true)=>{assert.ok(value,name);report.checks.push({name,passed:true});};
const git=(cwd:string,...argv:string[])=>execFileSync('git',['-c','user.name=Yed1z Canary','-c','user.email=canary@example.invalid',...argv],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
const baseArgs=sshArguments(target).slice(0,-1),remotePath=path.posix.join(target.workspaceRoot,workspace);
const sshRead=async(script:string,...values:string[])=>await new Promise<string>((resolve,reject)=>{
  const command=[target.remoteNode??'node','-e',script,...values].map(quoteRemote).join(' ');
  const child=spawn('ssh',[...baseArgs,command],{stdio:['ignore','pipe','pipe']});let out='';child.stdout.on('data',c=>{out+=c;if(out.length>200000)child.kill('SIGKILL');});child.stderr.resume();
  const timer=setTimeout(()=>child.kill('SIGKILL'),20000);child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code===0?resolve(out.trim()):reject(new Error('Read-only SSH helper failed: '+code));});
});
const siblingSnapshotScript=`const fs=require('fs'),p=require('path');const root=fs.realpathSync(process.argv[1]),skip=process.argv[2].split('/')[0];console.log(JSON.stringify(fs.readdirSync(root).filter(n=>n!==skip).sort().map(n=>{const s=fs.lstatSync(p.join(root,n));return {name:n,mtime:s.mtimeMs,size:s.size,mode:s.mode};})));`;
report.runnerSha256=await sshRead("console.log(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).digest('hex'))",target.remoteRunner!);
assert.match(report.runnerSha256,/^[a-f0-9]{64}$/);if(arg('--expected-runner-sha'))assert.equal(report.runnerSha256,arg('--expected-runner-sha'));
const siblingBefore=await sshRead(siblingSnapshotScript,target.workspaceRoot,workspace);
const remotes=path.join(directory,'remotes'),seed=path.join(directory,'seed');await mkdir(path.join(remotes,'org'),{recursive:true});await mkdir(seed);
const bare=path.join(remotes,'org','canary.git');git(directory,'init','--bare','--initial-branch=main',bare);git(bare,'config','http.receivepack','true');
git(seed,'init','--initial-branch=main');await writeFile(path.join(seed,'README.md'),'Actual SSH canary v1\n');git(seed,'add','.');git(seed,'commit','-m','canary base');git(seed,'push',bare,'main');
const firstHead=git(seed,'rev-parse','HEAD'),tokens={alice:'fixture-'+randomUUID(),bob:'fixture-'+randomUUID()},accounts=new Set<string>();
const http=createServer(async(req,res)=>{
  try {
    const decoded=Buffer.from((req.headers.authorization??'').slice(6),'base64').toString();const owner=decoded.split(':')[0];
    if(!(owner in tokens)||decoded!==owner+':'+tokens[owner as keyof typeof tokens]){res.writeHead(401,{'WWW-Authenticate':'Basic realm="canary"'});res.end();return;}
    accounts.add(owner);const url=new URL(req.url!,'http://localhost');if(!url.pathname.startsWith('/org/canary.git/')){res.writeHead(404);res.end();return;}
    const chunks:Buffer[]=[];let bytes=0;for await(const c of req){bytes+=c.length;if(bytes>20000000)throw new Error('fixture request bound');chunks.push(c);}
    const body=Buffer.concat(chunks),result=spawnSync('git',['http-backend'],{input:body,maxBuffer:20000000,env:{PATH:process.env.PATH,GIT_PROJECT_ROOT:remotes,GIT_HTTP_EXPORT_ALL:'1',PATH_INFO:url.pathname,QUERY_STRING:url.search.slice(1),REQUEST_METHOD:req.method,CONTENT_TYPE:req.headers['content-type']??'',REMOTE_USER:owner,CONTENT_LENGTH:String(body.length)}});
    const split=result.stdout.indexOf('\r\n\r\n');if(split<0)throw new Error('fixture CGI output');const headers:Record<string,string>={};let status=200;
    for(const line of result.stdout.subarray(0,split).toString().split('\r\n')){const i=line.indexOf(':'),key=line.slice(0,i),value=line.slice(i+1).trim();if(key==='Status')status=Number(value.split(' ')[0]);else headers[key]=value;}
    res.writeHead(status,headers);res.end(result.stdout.subarray(split+4));
  }catch{res.writeHead(500);res.end('Fixture failed');}
});
await new Promise<void>(r=>http.listen(0,'127.0.0.1',r));const address=http.address();assert.ok(address&&typeof address==='object');
const remotePort=38000+Math.floor(Math.random()*6000),origin='http://127.0.0.1:'+remotePort,repository=origin+'/org/canary.git';
const split=baseArgs.indexOf('--'),forwardArgs=[...baseArgs.slice(0,split),'-o','ExitOnForwardFailure=yes','-R',`127.0.0.1:${remotePort}:127.0.0.1:${address.port}`,...baseArgs.slice(split),"printf 'YED1Z_GIT_TUNNEL_READY\\n'; cat >/dev/null"];
const tunnel=spawn('ssh',forwardArgs,{stdio:['pipe','pipe','pipe']});tunnel.stderr.resume();
let app:Application|undefined;
try {
  await new Promise<void>((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(new Error('SSH reverse tunnel did not become ready')),20000);
    tunnel.once('error',reject);tunnel.once('close',code=>reject(new Error('SSH reverse tunnel exited '+code)));tunnel.stdout.on('data',chunk=>{output+=chunk;if(output.includes('YED1Z_GIT_TUNNEL_READY')){clearTimeout(timer);resolve();}});});
  check('private reverse tunnel established');
  const prepared=await executeRemote({target,workspace,operation:{kind:'prepare'},signal:AbortSignal.timeout(20000),approve:async()=>true});check('canary directory prepared by admitted runner',prepared.ok);
  app=new Application({directory:path.join(directory,'coordinator-state'),config:{...defaultConfig(),port:0,nodes:[],links:[],resourceGroups:[],providers:[],targets:[target],gitOrigins:[origin]}});
  const alice=app.store.createUser('Canary Alice','operator'),bob=app.store.createUser('Canary Bob','operator'),viewer=app.store.createUser('Canary Viewer','viewer');
  const project=app.store.put<Project>('project',{id:'canary-ssh-git',ownerId:alice.user.id,memberIds:[bob.user.id,viewer.user.id],targetId,workspace,name:'Actual SSH Git canary',description:'Isolated fixture only',routes:{},verifyRecipeIds:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  const base='http://127.0.0.1:'+await app.listen(),url='/api/projects/'+project.id+'/git';
  const api=async(method:string,endpoint:string,data?:unknown,token=alice.token)=>{const response=await fetch(base+endpoint,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(90000)});return {status:response.status,data:await response.json() as any};};
  const first=(await api('POST','/api/git-profiles',{label:'Canary Alice',origin,username:'alice',token:tokens.alice})).data;
  const second=(await api('POST','/api/git-profiles',{label:'Canary Bob',origin,username:'bob',token:tokens.bob},bob.token)).data;
  check('personal profile creation',first.id&&second.id);
  check('first account selected',(await api('POST',url+'/profile',{profileId:first.id})).status===200);
  check('colleague cannot select another account',(await api('POST',url+'/profile',{profileId:first.id},bob.token)).status===404);
  check('colleague selects own account',(await api('POST',url+'/profile',{profileId:second.id},bob.token)).status===200);
  check('viewer denied Git sync',(await api('POST',url+'/sync',{action:'clone',profileId:first.id,repository,branch:'main'},viewer.token)).status===403);
  check('remote folder observed empty',(await api('GET',url)).data.checkout.state==='empty');
  const sync=async(action:string,profileId:string,extra:Record<string,unknown>={},token=alice.token)=>{const response=await api('POST',url+'/sync',{action,profileId,...extra},token);if(response.status!==200)throw new Error(action+' failed: '+response.status+' '+JSON.stringify(response.data));return response.data;};
  const clone=await sync('clone',first.id,{repository,branch:'main'});check('clone on actual node',clone.head===firstHead);
  const checkout=(await api('GET',url)).data.checkout;check('remote checked out expected commit',checkout.head===firstHead&&checkout.repository===repository);
  await writeFile(path.join(seed,'README.md'),'Actual SSH canary v2\n');git(seed,'add','.');git(seed,'commit','-m','canary remote advance');git(seed,'push',bare,'main');const secondHead=git(seed,'rev-parse','HEAD');
  await sync('fetch',second.id,{repository,branch:'main',expectedHead:firstHead},bob.token);
  const fetched=(await api('GET',url)).data.checkout;check('fetch preserves remote worktree HEAD',fetched.head===firstHead&&fetched.trackingHead===secondHead);
  await sync('pull',second.id,{repository,branch:'main',expectedHead:firstHead},bob.token);check('pull fast-forward on actual node',(await api('GET',url)).data.checkout.head===secondHead);
  const written=await executeRemote({target,workspace,operation:{kind:'write',path:'canary-output.txt',content:'Actual SSH pipeline verified\n'},signal:AbortSignal.timeout(15000),approve:async()=>true});check('runner write confined to canary',written.ok);
  const commitScript=`const fs=require('fs'),cp=require('child_process'),p=require('path');const root=fs.realpathSync(process.argv[1]);if(!p.basename(root).startsWith('workbench-canary-20261130'))throw Error('canary guard');const args=['-C',root,'-c','user.name=Yed1z Canary','-c','user.email=canary@example.invalid','-c','core.hooksPath=/dev/null'];const run=(a)=>cp.execFileSync('git',[...args,...a],{encoding:'utf8',env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0'}}).trim();if(fs.realpathSync(run(['rev-parse','--show-toplevel']))!==root)throw Error('wrong root');run(['add','--','canary-output.txt']);run(['commit','-m','canary produced output']);console.log(run(['rev-parse','HEAD']));`;
  const pushedHead=await sshRead(commitScript,remotePath);check('canary-only commit created',/^[a-f0-9]{40,64}$/.test(pushedHead));
  const observation=await sync('inspect',second.id,{},bob.token);check('upstream observation before push',observation.remoteHead===secondHead);
  const denied=await api('POST',url+'/sync',{action:'push',profileId:second.id,repository,branch:'main',expectedHead:pushedHead,expectedRemoteHead:secondHead},bob.token);check('push requires explicit confirmation',denied.status===409&&denied.data.code==='GIT_CONFIRM');
  await sync('push',second.id,{repository,branch:'main',expectedHead:pushedHead,expectedRemoteHead:secondHead,confirm:true},bob.token);
  check('push reached fixture remote only',git(bare,'rev-parse','main')===pushedHead);check('both personal accounts used',accounts.has('alice')&&accounts.has('bob'));
  const receipts=app.store.all<GitSyncReceipt>('git-operation');check('four completed central receipts',receipts.length===4&&receipts.every(r=>r.status==='succeeded'&&r.remote));
  report.receipts=[];
  for(const receipt of receipts){const remote=await executeRemote({target,workspace,operation:{kind:'receipt',operationId:receipt.remote!.operationId},signal:AbortSignal.timeout(15000),approve:async()=>false});const node=remote.data as any;check('node receipt '+receipt.action,node?.state==='succeeded'&&node.resource?.path===remotePath&&node.generation===(target.runnerGeneration??1));report.receipts.push({action:receipt.action,central:receipt.id,node:receipt.remote!.operationId,status:node.state,resource:node.resource,processes:node.processes.length});}
  const receiptText=JSON.stringify(receipts)+JSON.stringify(report.receipts);check('no fixture credentials in receipts',!receiptText.includes(tokens.alice)&&!receiptText.includes(tokens.bob)&&!receiptText.includes('Authorization:'));
  const siblingAfter=await sshRead(siblingSnapshotScript,target.workspaceRoot,workspace);check('unrelated root entry metadata unchanged',siblingBefore===siblingAfter);
  report.scopeVerification='All mutating commands are scoped to the new canary directory or local fixture bare repository. Sibling root entry metadata was compared; arbitrary contents of unrelated projects were not read.';
  report.fixtureRepository=repository;report.installedHead=pushedHead;report.finishedAt=new Date().toISOString();report.status='passed';
}catch(error){report.status='failed';report.error=error instanceof Error?error.message:String(error);report.finishedAt=new Date().toISOString();process.exitCode=1;}
finally{await app?.close();tunnel.stdin.end();tunnel.kill('SIGTERM');await new Promise<void>(r=>http.close(()=>r()));await writeFile(path.join(directory,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({status:report.status,report:path.join(directory,'report.json'),checks:report.checks.length,error:report.error}));}
